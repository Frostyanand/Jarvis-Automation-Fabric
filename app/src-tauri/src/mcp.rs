//! Minimal MCP (Model Context Protocol) stdio client.
//!
//! Every Jarvis module ships an MCP server (`MCP_SERVER.bat`, newline-delimited JSON-RPC over stdio) that
//! describes its own tools. The master reaches modules through this client, so one mechanism covers cli-bridge,
//! audio-engine, plexo, the dev kit and the cloud router, and tool schemas come from the modules themselves.
//!
//! * Servers are spawned lazily on first use, kept warm, and reaped after `IDLE_SECS` without traffic.
//! * Only module ids listed in `modules/modules.json` with an `mcp_bat` can be started (no arbitrary commands).
//! * Several calls can be in flight on one server; responses are matched by JSON-RPC id.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

const IDLE_SECS: u64 = 600;
const INIT_TIMEOUT: Duration = Duration::from_secs(90);

type Pending = Arc<Mutex<HashMap<u64, mpsc::Sender<Value>>>>;

struct Server {
    child: Mutex<Child>,
    stdin: Mutex<ChildStdin>,
    pending: Pending,
    next: AtomicU64,
    alive: Arc<AtomicBool>,
    last_used: Mutex<Instant>,
}

fn servers() -> &'static Mutex<HashMap<String, Arc<Server>>> {
    static S: OnceLock<Mutex<HashMap<String, Arc<Server>>>> = OnceLock::new();
    S.get_or_init(|| {
        std::thread::spawn(reaper);
        Mutex::new(HashMap::new())
    })
}

fn reaper() {
    loop {
        std::thread::sleep(Duration::from_secs(30));
        let mut stale: Vec<(String, Arc<Server>)> = Vec::new();
        if let Ok(map) = servers().lock() {
            for (id, s) in map.iter() {
                let idle = s.last_used.lock().map(|t| t.elapsed().as_secs()).unwrap_or(0);
                let busy = s.pending.lock().map(|p| !p.is_empty()).unwrap_or(false);
                if !s.alive.load(Ordering::SeqCst) || (!busy && idle > IDLE_SECS) {
                    stale.push((id.clone(), s.clone()));
                }
            }
        }
        for (id, s) in stale {
            kill(&s);
            if let Ok(mut map) = servers().lock() {
                if map.get(&id).map(|cur| Arc::ptr_eq(cur, &s)).unwrap_or(false) {
                    map.remove(&id);
                }
            }
        }
    }
}

fn kill(s: &Server) {
    s.alive.store(false, Ordering::SeqCst);
    if let Ok(mut c) = s.child.lock() {
        let pid = c.id();
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            // The .bat wrapper starts the real server as a child: end the whole tree.
            let _ = Command::new("taskkill").args(["/PID", &pid.to_string(), "/T", "/F"]).creation_flags(0x0800_0000).output();
        }
        let _ = pid;
        let _ = c.kill();
        let _ = c.wait();
    }
}

/// Resolve a module id to its MCP launcher using modules.json (the single source of truth).
fn launcher(root: &Path, module: &str) -> Result<(std::path::PathBuf, std::path::PathBuf), String> {
    let txt = std::fs::read_to_string(root.join("modules").join("modules.json")).map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&txt).map_err(|e| e.to_string())?;
    let m = v["modules"]
        .as_array()
        .and_then(|a| a.iter().find(|m| m["id"].as_str() == Some(module)))
        .ok_or_else(|| format!("unknown module '{module}'"))?;
    let folder = m["folder"].as_str().ok_or("module has no folder")?;
    let bat = m["mcp_bat"].as_str().ok_or_else(|| format!("module '{module}' has no MCP server"))?;
    if folder.contains("..") || bat.contains("..") {
        return Err("invalid module path".into());
    }
    let dir = root.join("modules").join(folder);
    let path = dir.join(bat);
    if !path.exists() {
        return Err(format!("missing {}", path.display()));
    }
    Ok((dir, path))
}

fn spawn(root: &Path, module: &str) -> Result<Arc<Server>, String> {
    let (dir, bat) = launcher(root, module)?;
    let mut cmd = Command::new("cmd");
    cmd.arg("/C").arg(&bat).current_dir(&dir).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    cmd.env("JARVIS_ROOT", root);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let mut child = cmd.spawn().map_err(|e| format!("could not start {module} MCP server: {e}"))?;
    let stdin = child.stdin.take().ok_or("no stdin")?;
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let pending: Pending = Arc::new(Mutex::new(HashMap::new()));
    let alive = Arc::new(AtomicBool::new(true));
    {
        let pending = pending.clone();
        let alive = alive.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let Ok(line) = line else { break };
                let line = line.trim();
                if !line.starts_with('{') {
                    continue;
                }
                let Ok(v) = serde_json::from_str::<Value>(line) else { continue };
                if let Some(id) = v["id"].as_u64() {
                    if v.get("result").is_some() || v.get("error").is_some() {
                        if let Some(tx) = pending.lock().ok().and_then(|mut p| p.remove(&id)) {
                            let _ = tx.send(v);
                        }
                    }
                }
            }
            alive.store(false, Ordering::SeqCst);
            if let Ok(mut p) = pending.lock() {
                p.clear(); // dropping the senders wakes every waiter with an error
            }
        });
    }
    let server = Arc::new(Server {
        child: Mutex::new(child),
        stdin: Mutex::new(stdin),
        pending,
        next: AtomicU64::new(1),
        alive,
        last_used: Mutex::new(Instant::now()),
    });
    // MCP handshake.
    let init = json!({
        "protocolVersion": "2024-11-05",
        "capabilities": {},
        "clientInfo": { "name": "jarvis-master", "version": "1" }
    });
    if let Err(e) = rpc(&server, "initialize", init, INIT_TIMEOUT) {
        kill(&server);
        return Err(format!("{module} MCP server did not initialize: {e}"));
    }
    let _ = write_line(&server, &json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }));
    Ok(server)
}

fn write_line(s: &Server, v: &Value) -> Result<(), String> {
    let mut stdin = s.stdin.lock().map_err(|_| "stdin poisoned")?;
    let mut line = v.to_string();
    line.push('\n');
    stdin.write_all(line.as_bytes()).map_err(|e| e.to_string())?;
    stdin.flush().map_err(|e| e.to_string())
}

fn rpc(s: &Server, method: &str, params: Value, timeout: Duration) -> Result<Value, String> {
    if !s.alive.load(Ordering::SeqCst) {
        return Err("server is not running".into());
    }
    let id = s.next.fetch_add(1, Ordering::SeqCst);
    let (tx, rx) = mpsc::channel();
    s.pending.lock().map_err(|_| "pending poisoned")?.insert(id, tx);
    if let Ok(mut t) = s.last_used.lock() {
        *t = Instant::now();
    }
    if let Err(e) = write_line(s, &json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params })) {
        let _ = s.pending.lock().map(|mut p| p.remove(&id));
        return Err(e);
    }
    let res = rx.recv_timeout(timeout);
    if let Ok(mut t) = s.last_used.lock() {
        *t = Instant::now();
    }
    match res {
        Ok(v) => {
            if let Some(e) = v.get("error") {
                Err(e["message"].as_str().unwrap_or("MCP error").to_string())
            } else {
                Ok(v["result"].clone())
            }
        }
        Err(mpsc::RecvTimeoutError::Timeout) => {
            let _ = s.pending.lock().map(|mut p| p.remove(&id));
            Err(format!("timed out after {} s", timeout.as_secs()))
        }
        Err(_) => Err("server closed the connection".into()),
    }
}

fn get_or_spawn(root: &Path, module: &str) -> Result<Arc<Server>, String> {
    {
        let map = servers().lock().map_err(|_| "servers poisoned")?;
        if let Some(s) = map.get(module) {
            if s.alive.load(Ordering::SeqCst) {
                return Ok(s.clone());
            }
        }
    }
    let fresh = spawn(root, module)?;
    let mut map = servers().lock().map_err(|_| "servers poisoned")?;
    // Another caller may have raced us; keep the first and discard ours.
    if let Some(s) = map.get(module) {
        if s.alive.load(Ordering::SeqCst) {
            let keep = s.clone();
            drop(map);
            kill(&fresh);
            return Ok(keep);
        }
    }
    map.insert(module.to_string(), fresh.clone());
    Ok(fresh)
}

/// One JSON-RPC request to a module's MCP server (`tools/list`, `tools/call`, ...). Blocking: call from a worker thread.
pub fn request(root: &Path, module: &str, method: &str, params: Value, timeout_ms: u64) -> Result<Value, String> {
    let timeout = Duration::from_millis(timeout_ms.clamp(1_000, 3_600_000));
    let s = get_or_spawn(root, module)?;
    match rpc(&s, method, params.clone(), timeout) {
        // A server that died between calls: restart once and retry. A call that may already have executed is never replayed.
        Err(e) if e == "server is not running" || e == "server closed the connection" => {
            if let Ok(mut map) = servers().lock() {
                map.remove(module);
            }
            kill(&s);
            if method == "tools/call" && e == "server closed the connection" {
                return Err(e);
            }
            let s2 = get_or_spawn(root, module)?;
            rpc(&s2, method, params, timeout)
        }
        other => other,
    }
}

pub fn stop(module: &str) {
    if let Ok(mut map) = servers().lock() {
        if let Some(s) = map.remove(module) {
            kill(&s);
        }
    }
}

pub fn shutdown_all() {
    let all: Vec<Arc<Server>> = servers().lock().map(|mut m| m.drain().map(|(_, s)| s).collect()).unwrap_or_default();
    for s in all {
        kill(&s);
    }
}

pub fn running() -> Vec<String> {
    servers()
        .lock()
        .map(|m| m.iter().filter(|(_, s)| s.alive.load(Ordering::SeqCst)).map(|(k, _)| k.clone()).collect())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Needs the real fabric: `cargo test mcp -- --ignored` with JARVIS_ROOT set.
    #[test]
    #[ignore]
    fn talks_to_real_module_servers() {
        let root = std::path::PathBuf::from(std::env::var("JARVIS_ROOT").expect("JARVIS_ROOT"));
        let list = request(&root, "cloud-router", "tools/list", json!({}), 90_000).expect("tools/list");
        let n = list["tools"].as_array().map(|a| a.len()).unwrap_or(0);
        assert!(n >= 8, "cloud-router should list its tools, got {n}");
        let st = request(&root, "cloud-router", "tools/call", json!({"name": "router_status", "arguments": {}}), 60_000).expect("router_status");
        assert!(st["content"][0]["text"].as_str().unwrap_or("").contains("builtin"));
        // two calls in flight on one server (responses matched by id)
        let (r1, r2) = std::thread::scope(|s| {
            let a = s.spawn(|| request(&root, "cloud-router", "tools/call", json!({"name": "router_status", "arguments": {}}), 60_000));
            let b = s.spawn(|| request(&root, "cloud-router", "tools/call", json!({"name": "route_list_endpoints", "arguments": {}}), 60_000));
            (a.join().unwrap(), b.join().unwrap())
        });
        assert!(r1.is_ok() && r2.is_ok());
        assert!(running().contains(&"cloud-router".to_string()));
        assert!(request(&root, "no-such-module", "tools/list", json!({}), 5_000).is_err());
        stop("cloud-router");
        assert!(!running().contains(&"cloud-router".to_string()));
        let dk = request(&root, "agentic-dev-kit", "tools/list", json!({}), 90_000).expect("dev kit");
        assert!(dk["tools"].as_array().map(|a| a.len()).unwrap_or(0) >= 20);
        shutdown_all();
    }
}
