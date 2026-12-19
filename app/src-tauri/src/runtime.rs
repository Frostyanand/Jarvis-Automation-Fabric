//! Model runtime manager.
//!
//! One model is resident at a time (6 GB VRAM). Each mode (command / companion)
//! names a model in app/runtime.json. `ensure(mode)` releases the other mode's
//! lease and asks Jarvis Core for a new one: Core owns the Ollama runtime, so it
//! spawns the worker, imports a GGUF if needed and preloads the model into VRAM.
//! Chat streams from that worker's /api/chat and is forwarded to the UI as events.

use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize)]
pub struct Lease {
    pub mode: String,
    pub lease_id: String,
    pub port: u16,
    pub model: String,
    pub label: String,
    pub num_ctx: u64,
    pub execution_mode: String,
    pub gpu_pct: u64,
    pub vram_mb: u64,
    pub load_sec: f64,
}

#[derive(Default)]
struct State {
    active: Option<Lease>,
}

fn state() -> &'static Mutex<State> {
    static S: OnceLock<Mutex<State>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(State::default()))
}
/// Serializes swaps so two ensure() calls never race on the GPU.
fn swap_lock() -> &'static Mutex<()> {
    static L: OnceLock<Mutex<()>> = OnceLock::new();
    L.get_or_init(|| Mutex::new(()))
}
fn cancelled() -> &'static Mutex<HashSet<String>> {
    static C: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    C.get_or_init(|| Mutex::new(HashSet::new()))
}

pub fn config(root: &Path) -> Value {
    std::fs::read_to_string(root.join("app").join("runtime.json"))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_else(|| json!({}))
}

fn mode_cfg(root: &Path, mode: &str) -> Result<Value, String> {
    config(root)
        .get("modes")
        .and_then(|m| m.get(mode))
        .cloned()
        .ok_or_else(|| format!("app/runtime.json has no model for mode '{mode}'"))
}

fn emit_status(app: &AppHandle, mode: &str, status: &str, extra: Value) {
    let mut v = json!({ "mode": mode, "status": status });
    if let (Some(o), Some(e)) = (v.as_object_mut(), extra.as_object()) {
        for (k, val) in e {
            o.insert(k.clone(), val.clone());
        }
    }
    let _ = app.emit("runtime-status", v);
}

// ------------------------------------------------------------ core client

/// Port of Jarvis Core, from runtime.json `core_url` (default 11440).
fn core_port(root: &Path) -> u16 {
    config(root)
        .get("core_url")
        .and_then(|v| v.as_str())
        .and_then(|u| u.trim_end_matches('/').rsplit(':').next().and_then(|p| p.parse().ok()))
        .unwrap_or(11440)
}

/// POST JSON to Core and return the parsed body (Core answers errors as JSON too).
fn core_post(root: &Path, path: &str, body: &Value, timeout_s: u64) -> Result<Value, String> {
    let raw = http_post(core_port(root), path, &body.to_string(), timeout_s).ok_or("Jarvis Core is not reachable on :11440")?;
    let json_part = raw.split_once("\r\n\r\n").map(|(_, b)| b).unwrap_or("");
    serde_json::from_str(json_part).map_err(|_| format!("Core returned non-JSON: {}", raw.chars().take(200).collect::<String>()))
}

fn rel_to_abs(root: &Path, p: &str) -> String {
    let pb = PathBuf::from(p);
    if pb.is_absolute() { pb } else { root.join(pb) }.display().to_string()
}

fn release_lease(root: &Path, lease: &Lease) {
    let _ = core_post(root, "/v1/runtime/release", &json!({ "lease_id": lease.lease_id, "reason": "jarvis_ui_swap" }), 30);
}

/// Make `mode`'s model resident (releasing any other), returning its lease.
/// Core does all the work: worker spawn, optional GGUF import, VRAM preload.
pub fn ensure(app: &AppHandle, root: &Path, mode: &str) -> Result<Lease, String> {
    let _g = swap_lock().lock().unwrap_or_else(|e| e.into_inner());
    let cur = state().lock().unwrap().active.clone();
    if let Some(l) = &cur {
        if l.mode == mode && worker_alive(l.port) {
            emit_status(app, mode, "ready", serde_json::to_value(l).unwrap_or_default());
            return Ok(l.clone());
        }
        emit_status(app, &l.mode, "unloading", json!({}));
        release_lease(root, l);
        state().lock().unwrap().active = None;
        emit_status(app, &l.mode, "unloaded", json!({}));
    }

    let mc = mode_cfg(root, mode)?;
    let label = mc.get("label").and_then(|v| v.as_str()).unwrap_or("model").to_string();
    emit_status(app, mode, "loading", json!({ "label": label }));
    let started = Instant::now();

    let s = |k: &str| mc.get(k).and_then(|v| v.as_str()).map(|x| x.to_string());
    let n = |k: &str, d: u64| mc.get(k).and_then(|v| v.as_u64()).unwrap_or(d);
    let tag = s("tag").ok_or("runtime.json mode is missing 'tag'")?;
    let mut req = json!({
        "module": MODULE_ID,
        "engine": "ollama",
        "model": tag,
        "domain": mode,
        "num_ctx": n("num_ctx", 8192),
        "kv_cache_type": "q8_0",
        "flash_attention": true,
        "num_parallel": 1,
        "priority": 70,
        // Short TTL + heartbeat: if the app dies without releasing, Core frees the GPU within ~2 min.
        "ttl_sec": LEASE_TTL_SEC,
        "runtime_preference": "gpu",
        "allow_gpu_cpu_offload": true,
        "allow_cpu_fallback": true,
        "preload": true,
    });
    if let Some(v) = s("models_dir") { req["models_dir"] = json!(rel_to_abs(root, &v)); }
    if let Some(v) = s("gguf") { req["gguf_path"] = json!(rel_to_abs(root, &v)); }
    if n("vram_est_mb", 0) > 0 { req["vram_est_mb"] = json!(n("vram_est_mb", 0)); }

    let mut res = core_post(root, "/v1/runtime/acquire", &req, 900);
    // GPU busy (e.g. a protected voice session): retry letting Core pick offload/CPU.
    if matches!(&res, Ok(v) if v.get("ok").and_then(|b| b.as_bool()) != Some(true)) {
        req["runtime_preference"] = json!("auto");
        res = core_post(root, "/v1/runtime/acquire", &req, 900);
    }
    let v = match res {
        Ok(v) if v.get("ok").and_then(|b| b.as_bool()) == Some(true) => v,
        Ok(v) => {
            let e = v.get("error").and_then(|x| x.as_str()).unwrap_or("Core refused the lease").to_string();
            emit_status(app, mode, "error", json!({ "error": e }));
            return Err(e);
        }
        Err(e) => {
            emit_status(app, mode, "error", json!({ "error": e }));
            return Err(e);
        }
    };
    let pre = v.get("preload").cloned().unwrap_or_else(|| json!({}));
    if pre.get("ok").and_then(|b| b.as_bool()) == Some(false) {
        let e = pre.get("error").and_then(|x| x.as_str()).unwrap_or("model failed to load").to_string();
        emit_status(app, mode, "error", json!({ "error": e }));
        return Err(e);
    }
    let lease = Lease {
        mode: mode.to_string(),
        lease_id: v.get("lease_id").and_then(|x| x.as_str()).unwrap_or("").to_string(),
        port: v.get("port").and_then(|x| x.as_u64()).unwrap_or(0) as u16,
        model: v.get("base_model").or(v.get("model")).and_then(|x| x.as_str()).unwrap_or("").to_string(),
        label,
        num_ctx: v.get("num_ctx").and_then(|x| x.as_u64()).unwrap_or(8192),
        execution_mode: v.get("execution_mode").and_then(|x| x.as_str()).unwrap_or("").to_string(),
        gpu_pct: pre.get("gpu_pct").and_then(|x| x.as_u64()).unwrap_or(0),
        vram_mb: pre.get("vram_mb").and_then(|x| x.as_u64()).unwrap_or(0),
        load_sec: started.elapsed().as_secs_f64(),
    };
    state().lock().unwrap().active = Some(lease.clone());
    emit_status(app, mode, "ready", serde_json::to_value(&lease).unwrap_or_default());
    Ok(lease)
}

const LEASE_TTL_SEC: u64 = 120;
const MODULE_ID: &str = "jarvis-ui";

/// Free the GPU on exit. Releases by module (not just the lease we know about), so a
/// lease Core is still granting/preloading is covered: wait for that swap to land,
/// then release again.
pub fn release_all(root: &Path) {
    let by_module = || {
        let _ = core_post(root, "/v1/runtime/release", &json!({ "module": MODULE_ID, "reason": "jarvis_ui_exit" }), 30);
    };
    by_module();
    let deadline = Instant::now() + Duration::from_secs(180);
    loop {
        match swap_lock().try_lock() {
            Ok(_g) => break,
            Err(std::sync::TryLockError::Poisoned(_)) => break,
            Err(std::sync::TryLockError::WouldBlock) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(250)),
            Err(_) => break,
        }
    }
    state().lock().unwrap().active = None;
    by_module();
}

pub fn active() -> Option<Lease> {
    state().lock().unwrap().active.clone()
}

/// Keep Core's lease alive while the app runs.
pub fn spawn_heartbeat() {
    std::thread::spawn(|| loop {
        std::thread::sleep(Duration::from_secs(20));
        if let Some(l) = active() {
            let _ = http_post(11440, "/v1/runtime/heartbeat", &json!({ "lease_id": l.lease_id }).to_string(), 5);
        }
    });
}

// ------------------------------------------------------------ http

fn connect(port: u16, timeout_s: u64) -> Option<TcpStream> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let s = TcpStream::connect_timeout(&addr, Duration::from_millis(1500)).ok()?;
    let _ = s.set_read_timeout(Some(Duration::from_secs(timeout_s)));
    let _ = s.set_write_timeout(Some(Duration::from_secs(10)));
    Some(s)
}

fn worker_alive(port: u16) -> bool {
    connect(port, 2).is_some()
}

fn http_post(port: u16, path: &str, body: &str, timeout_s: u64) -> Option<String> {
    let mut s = connect(port, timeout_s)?;
    let req = format!(
        "POST {path} HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    s.write_all(req.as_bytes()).ok()?;
    let mut buf = String::new();
    let _ = s.read_to_string(&mut buf);
    Some(buf)
}

// ------------------------------------------------------------ chat

pub fn cancel(id: &str) {
    cancelled().lock().unwrap().insert(id.to_string());
}

fn is_cancelled(id: &str) -> bool {
    cancelled().lock().unwrap().contains(id)
}

fn emit_chat(app: &AppHandle, id: &str, v: Value) {
    let mut v = v;
    v["id"] = json!(id);
    let _ = app.emit("chat-event", v);
}

/// Stream one chat turn. Runs on a worker thread.
pub fn chat(app: AppHandle, root: PathBuf, id: String, mode: String, messages: Value) {
    let result = (|| -> Result<(), String> {
        let lease = ensure(&app, &root, &mode)?;
        let mc = mode_cfg(&root, &mode)?;
        let want_think = mc.get("think").and_then(|v| v.as_bool()).unwrap_or(false);
        let mut options = mc.get("options").cloned().unwrap_or_else(|| json!({}));
        options["num_ctx"] = json!(lease.num_ctx);

        let mut think = want_think;
        for attempt in 0..2 {
            let body = json!({
                "model": lease.model,
                "messages": messages,
                "stream": true,
                "keep_alive": -1,
                "think": think,
                "options": options,
            })
            .to_string();
            match stream_once(&app, &id, lease.port, &body)? {
                StreamEnd::Done => return Ok(()),
                StreamEnd::ThinkUnsupported if attempt == 0 && think => {
                    think = false;
                    continue;
                }
                StreamEnd::ThinkUnsupported => return Err("model rejected the request".into()),
            }
        }
        Ok(())
    })();
    if let Err(e) = result {
        emit_chat(&app, &id, json!({ "type": "error", "message": e }));
    }
    cancelled().lock().unwrap().remove(&id);
}

enum StreamEnd {
    Done,
    ThinkUnsupported,
}

fn stream_once(app: &AppHandle, id: &str, port: u16, body: &str) -> Result<StreamEnd, String> {
    let mut s = connect(port, 180).ok_or("model worker is not reachable")?;
    let req = format!(
        "POST /api/chat HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    s.write_all(req.as_bytes()).map_err(|e| e.to_string())?;
    let mut r = BufReader::new(s);
    // headers
    let mut status_line = String::new();
    r.read_line(&mut status_line).map_err(|e| e.to_string())?;
    let status: u16 = status_line.split_whitespace().nth(1).and_then(|c| c.parse().ok()).unwrap_or(0);
    loop {
        let mut h = String::new();
        if r.read_line(&mut h).map_err(|e| e.to_string())? == 0 || h == "\r\n" || h == "\n" {
            break;
        }
    }
    if status >= 300 {
        let mut rest = String::new();
        let _ = r.read_to_string(&mut rest);
        if rest.contains("does not support thinking") {
            return Ok(StreamEnd::ThinkUnsupported);
        }
        return Err(format!("model error {status}: {}", rest.chars().take(300).collect::<String>()));
    }
    let started = Instant::now();
    let mut first = true;
    for line in r.lines() {
        if is_cancelled(id) {
            // Dropping the connection makes Ollama stop generating.
            emit_chat(app, id, json!({ "type": "done", "cancelled": true }));
            return Ok(StreamEnd::Done);
        }
        let line = match line {
            Ok(l) => l,
            Err(e) => return Err(format!("stream interrupted: {e}")),
        };
        if line.trim().is_empty() {
            continue;
        }
        let v: Value = match serde_json::from_str(&line) {
            Ok(v) => v,
            Err(_) => continue,
        };
        if let Some(err) = v.get("error").and_then(|e| e.as_str()) {
            if err.contains("does not support thinking") {
                return Ok(StreamEnd::ThinkUnsupported);
            }
            return Err(err.to_string());
        }
        let msg = &v["message"];
        if let Some(t) = msg.get("thinking").and_then(|t| t.as_str()) {
            if !t.is_empty() {
                emit_chat(app, id, json!({ "type": "reasoning", "text": t }));
            }
        }
        if let Some(t) = msg.get("content").and_then(|t| t.as_str()) {
            if !t.is_empty() {
                if first {
                    first = false;
                    emit_chat(app, id, json!({ "type": "first", "ttft_ms": started.elapsed().as_millis() as u64 }));
                }
                emit_chat(app, id, json!({ "type": "delta", "text": t }));
            }
        }
        if v.get("done").and_then(|d| d.as_bool()) == Some(true) {
            let ec = v.get("eval_count").and_then(|x| x.as_f64()).unwrap_or(0.0);
            let ed = v.get("eval_duration").and_then(|x| x.as_f64()).unwrap_or(0.0);
            let tps = if ed > 0.0 { ec / (ed / 1e9) } else { 0.0 };
            emit_chat(app, id, json!({ "type": "done", "tokens": ec, "tok_s": (tps * 10.0).round() / 10.0 }));
            return Ok(StreamEnd::Done);
        }
    }
    emit_chat(app, id, json!({ "type": "done" }));
    Ok(StreamEnd::Done)
}
