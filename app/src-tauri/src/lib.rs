//! Jarvis desktop shell.
//!
//! Deliberately tiny: it finds the Jarvis root, launches the fabric
//! (Core, memory, essential modules) and answers loopback health probes for
//! the UI. No HTTP client crate. Probes are raw HTTP/1.0 over a TcpStream
//! and are restricted to 127.0.0.1.

mod mcp;
mod runtime;

use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BootStep {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub port: Option<u16>,
    #[serde(default)]
    pub health_path: Option<String>,
    #[serde(default)]
    pub optional: Option<bool>,
    /// Check health via Core's /v1/services for this module id.
    #[serde(default)]
    pub module: Option<String>,
    /// Script to launch for this step, relative to the Jarvis root.
    #[serde(default, skip_serializing)]
    pub start: Option<String>,
}

#[derive(Debug, Deserialize)]
struct BootConfig {
    #[serde(default)]
    start_script: Option<String>,
    #[serde(default)]
    steps: Vec<BootStep>,
}

#[derive(Debug, Serialize)]
pub struct ProbeResult {
    ok: bool,
    status: u16,
    body: Option<String>,
}

/// Locate the Jarvis root: $JARVIS_ROOT, else walk up from the exe and the cwd
/// until a folder containing modules/modules.json is found.
fn jarvis_root() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("JARVIS_ROOT") {
        let p = PathBuf::from(p);
        if p.join("modules").join("modules.json").exists() {
            return Some(p);
        }
    }
    let mut starts: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(d) = exe.parent() {
            starts.push(d.to_path_buf());
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        starts.push(cwd);
    }
    for s in starts {
        let mut cur: Option<&Path> = Some(s.as_path());
        while let Some(dir) = cur {
            if dir.join("modules").join("modules.json").exists() {
                return Some(dir.to_path_buf());
            }
            cur = dir.parent();
        }
    }
    None
}

fn load_config() -> BootConfig {
    let fallback = BootConfig {
        start_script: Some("scripts/start.ps1".into()),
        steps: vec![BootStep {
            id: "core".into(),
            label: "Jarvis Core broker".into(),
            port: Some(11440),
            health_path: Some("/health".into()),
            optional: None,
            module: None,
            start: None,
        }],
    };
    let Some(root) = jarvis_root() else { return fallback };
    match std::fs::read_to_string(root.join("app").join("boot.json")) {
        Ok(txt) => serde_json::from_str(&txt).unwrap_or(fallback),
        Err(_) => fallback,
    }
}

#[tauri::command]
fn boot_steps() -> Vec<BootStep> {
    load_config().steps
}

#[tauri::command]
fn fabric_root() -> Option<String> {
    jarvis_root().map(|p| p.display().to_string())
}

/// Spawn a script detached and hidden. `.ps1` → PowerShell, `.bat/.cmd` → cmd, else sh.
fn spawn_script(root: &Path, rel: &str) -> Result<(), String> {
    let path = root.join(rel);
    if !path.exists() {
        return Err(format!("missing {}", path.display()));
    }
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let mut cmd = match ext.as_str() {
        "ps1" => {
            let shell = if cfg!(windows) { "powershell" } else { "pwsh" };
            let mut c = Command::new(shell);
            c.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]).arg(&path);
            c
        }
        "bat" | "cmd" => {
            let mut c = Command::new("cmd");
            c.arg("/C").arg(&path);
            c
        }
        _ => {
            let mut c = Command::new("sh");
            c.arg(&path);
            c
        }
    };
    cmd.current_dir(root).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
fn start_fabric() -> Result<String, String> {
    let root = jarvis_root().ok_or("Jarvis root not found (set JARVIS_ROOT)")?;
    let cfg = load_config();
    let mut started = Vec::new();
    // Skip launching if Core is already healthy.
    if !probe(11440, "/health").ok {
        if let Some(s) = cfg.start_script.as_deref() {
            spawn_script(&root, s)?;
            started.push(s.to_string());
        }
    }
    for step in &cfg.steps {
        if let (Some(s), Some(port)) = (step.start.as_deref(), step.port) {
            if !probe(port, step.health_path.as_deref().unwrap_or("/health")).ok && spawn_script(&root, s).is_ok() {
                started.push(s.to_string());
            }
        }
    }
    Ok(if started.is_empty() { "already running".into() } else { started.join(", ") })
}

fn probe(port: u16, path: &str) -> ProbeResult {
    let fail = ProbeResult { ok: false, status: 0, body: None };
    let path = if path.starts_with('/') { path.to_string() } else { format!("/{path}") };
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut s) = TcpStream::connect_timeout(&addr, Duration::from_millis(700)) else { return fail };
    let _ = s.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = s.set_write_timeout(Some(Duration::from_secs(2)));
    let req = format!("GET {path} HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\nAccept: application/json\r\nConnection: close\r\n\r\n");
    if s.write_all(req.as_bytes()).is_err() {
        return fail;
    }
    let mut buf = Vec::new();
    let _ = s.take(4 * 1024 * 1024).read_to_end(&mut buf);
    let Some(split) = buf.windows(4).position(|w| w == b"\r\n\r\n") else { return fail };
    let head = String::from_utf8_lossy(&buf[..split]).to_string();
    let raw = &buf[split + 4..];
    let status: u16 = head.split_whitespace().nth(1).and_then(|c| c.parse().ok()).unwrap_or(0);
    let chunked = head.to_ascii_lowercase().contains("transfer-encoding: chunked");
    let bytes = if chunked { dechunk(raw) } else { raw.to_vec() };
    ProbeResult { ok: (200..300).contains(&status), status, body: Some(String::from_utf8_lossy(&bytes).into_owned()) }
}

/// Decode a chunked body, working on bytes so multi-byte UTF-8 can't split.
fn dechunk(mut s: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    while let Some(nl) = s.windows(2).position(|w| w == b"\r\n") {
        let line = String::from_utf8_lossy(&s[..nl]);
        let size = usize::from_str_radix(line.trim().split(';').next().unwrap_or("0"), 16).unwrap_or(0);
        let rest = &s[nl + 2..];
        if size == 0 || rest.len() < size {
            break;
        }
        out.extend_from_slice(&rest[..size]);
        s = &rest[size..];
        if s.starts_with(b"\r\n") {
            s = &s[2..];
        }
    }
    out
}

/// Loopback-only HTTP request with a JSON body and optional Bearer auth header. Never leaves 127.0.0.1.
fn request_auth(port: u16, method: &str, path: &str, body: &str, bearer: Option<&str>, timeout_ms: u64) -> ProbeResult {
    let fail = ProbeResult { ok: false, status: 0, body: None };
    let method = match method.to_ascii_uppercase().as_str() {
        "GET" => "GET",
        "POST" => "POST",
        "PUT" => "PUT",
        "PATCH" => "PATCH",
        "DELETE" => "DELETE",
        _ => return fail,
    };
    let path = if path.starts_with('/') { path.to_string() } else { format!("/{path}") };
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut s) = TcpStream::connect_timeout(&addr, Duration::from_millis(1500)) else { return fail };
    let _ = s.set_read_timeout(Some(Duration::from_millis(timeout_ms.clamp(1_000, 1_800_000))));
    let _ = s.set_write_timeout(Some(Duration::from_secs(10)));
    let auth_line = bearer
        .filter(|t| !t.is_empty())
        .map(|t| format!("Authorization: Bearer {t}\r\n"))
        .unwrap_or_default();
    let req = format!(
        "{method} {path} HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\nAccept: application/json\r\n{auth_line}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    if s.write_all(req.as_bytes()).is_err() || s.write_all(body.as_bytes()).is_err() {
        return fail;
    }
    let mut buf = Vec::new();
    let _ = s.take(16 * 1024 * 1024).read_to_end(&mut buf);
    let Some(split) = buf.windows(4).position(|w| w == b"\r\n\r\n") else { return fail };
    let head = String::from_utf8_lossy(&buf[..split]).to_string();
    let raw = &buf[split + 4..];
    let status: u16 = head.split_whitespace().nth(1).and_then(|c| c.parse().ok()).unwrap_or(0);
    let chunked = head.to_ascii_lowercase().contains("transfer-encoding: chunked");
    let bytes = if chunked { dechunk(raw) } else { raw.to_vec() };
    ProbeResult { ok: (200..300).contains(&status), status, body: Some(String::from_utf8_lossy(&bytes).into_owned()) }
}

fn request(port: u16, method: &str, path: &str, body: &str, timeout_ms: u64) -> ProbeResult {
    request_auth(port, method, path, body, None, timeout_ms)
}

/// Authenticated loopback call to Memory Fabric (`127.0.0.1:11442`).
/// Tokens are read inside Rust and NEVER exposed to the webview JS. Only `master` and `buddy` clients are allowed.
#[tauri::command]
async fn mem_request(client: String, method: String, path: String, body: Option<String>, timeout_ms: Option<u64>) -> ProbeResult {
    let fail = ProbeResult { ok: false, status: 0, body: None };
    if client != "master" && client != "buddy" {
        return ProbeResult { ok: false, status: 403, body: Some("{\"error\":{\"code\":\"forbidden\",\"message\":\"invalid mem client\"}}".into()) };
    }
    let Some(root) = jarvis_root() else { return fail };
    let token_path = root.join("workspaces").join("memory-fabric").join("clients").join(format!("{client}.token"));
    let Ok(tok) = std::fs::read_to_string(token_path) else {
        return ProbeResult { ok: false, status: 401, body: Some("{\"error\":{\"code\":\"no_token\",\"message\":\"memory client token missing\"}}".into()) };
    };
    let tok = tok.trim().to_string();
    let body = body.unwrap_or_default();
    let t = timeout_ms.unwrap_or(10_000);
    tauri::async_runtime::spawn_blocking(move || request_auth(11442, &method, &path, &body, Some(&tok), t))
        .await
        .unwrap_or(fail)
}

#[tauri::command]
async fn local_request(port: u16, method: String, path: String, body: Option<String>, timeout_ms: Option<u64>) -> ProbeResult {
    let body = body.unwrap_or_default();
    let t = timeout_ms.unwrap_or(120_000);
    tauri::async_runtime::spawn_blocking(move || request(port, &method, &path, &body, t))
        .await
        .unwrap_or(ProbeResult { ok: false, status: 0, body: None })
}

/// Loopback-only GET used for health checks and Core telemetry.
#[tauri::command]
async fn probe_local(port: u16, path: String) -> ProbeResult {
    tauri::async_runtime::spawn_blocking(move || probe(port, &path))
        .await
        .unwrap_or(ProbeResult { ok: false, status: 0, body: None })
}


// ------------------------------------------------------------ module MCP + registry

/// One JSON-RPC request to a module's MCP server, started on demand (see mcp.rs).
#[tauri::command]
async fn mcp_rpc(module: String, method: String, params: Option<serde_json::Value>, timeout_ms: Option<u64>) -> Result<serde_json::Value, String> {
    let root = root_or_err()?;
    let t = timeout_ms.unwrap_or(120_000);
    tauri::async_runtime::spawn_blocking(move || mcp::request(&root, &module, &method, params.unwrap_or(serde_json::json!({})), t))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn mcp_stop(module: String) {
    mcp::stop(&module);
}

#[tauri::command]
fn mcp_running() -> Vec<String> {
    mcp::running()
}

#[derive(Serialize)]
struct RegistryFile {
    path: String,
    text: String,
}

fn collect_files(dir: &Path, root: &Path, exts: &[&str], out: &mut Vec<RegistryFile>, budget: &mut usize) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut entries: Vec<_> = rd.flatten().collect();
    entries.sort_by_key(|e| e.file_name());
    for e in entries {
        let p = e.path();
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        if p.is_dir() {
            collect_files(&p, root, exts, out, budget);
        } else if p.extension().and_then(|x| x.to_str()).map(|x| exts.contains(&x.to_ascii_lowercase().as_str())).unwrap_or(false) {
            let Ok(meta) = e.metadata() else { continue };
            if meta.len() > 600_000 || (meta.len() as usize) > *budget {
                continue;
            }
            if let Ok(text) = std::fs::read_to_string(&p) {
                *budget -= text.len().min(*budget);
                let rel = p.strip_prefix(root).unwrap_or(&p).to_string_lossy().replace('\\', "/");
                out.push(RegistryFile { path: rel, text });
            }
        }
    }
}

/// Capability registry, skills and MCP snapshots: everything under <root>/registry plus each module's own
/// jarvis_capabilities.json. Read fresh each time so they can be edited without rebuilding the app.
#[tauri::command]
fn registry_files() -> Result<Vec<RegistryFile>, String> {
    let root = root_or_err()?;
    let mut out = Vec::new();
    let mut budget: usize = 6_000_000;
    collect_files(&root.join("registry"), &root, &["json", "md"], &mut out, &mut budget);
    let mods_json = root.join("modules").join("modules.json");
    if let Ok(text) = std::fs::read_to_string(&mods_json) {
        out.push(RegistryFile { path: "modules/modules.json".to_string(), text });
    }
    if let Ok(rd) = std::fs::read_dir(root.join("modules")) {
        for m in rd.flatten() {
            let f = m.path().join("jarvis_capabilities.json");
            if let Ok(text) = std::fs::read_to_string(&f) {
                let rel = f.strip_prefix(&root).unwrap_or(&f).to_string_lossy().replace('\\', "/");
                out.push(RegistryFile { path: rel, text });
            }
        }
    }
    Ok(out)
}

// ------------------------------------------------------------ model runtime

fn root_or_err() -> Result<PathBuf, String> {
    jarvis_root().ok_or_else(|| "Jarvis root not found (set JARVIS_ROOT)".to_string())
}

/// Make this mode's model resident on the GPU (releasing the other one).
#[tauri::command]
async fn runtime_ensure(app: tauri::AppHandle, mode: String) -> Result<runtime::Lease, String> {
    let root = root_or_err()?;
    tauri::async_runtime::spawn_blocking(move || runtime::ensure(&app, &root, &mode))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn runtime_active() -> Option<runtime::Lease> {
    runtime::active()
}

#[tauri::command]
fn runtime_config() -> serde_json::Value {
    jarvis_root().map(|r| runtime::config(&r)).unwrap_or(serde_json::Value::Null)
}

/// System prompt for a mode, read fresh from disk so it can be edited live.
#[tauri::command]
fn get_prompt(mode: String) -> Result<String, String> {
    let root = root_or_err()?;
    let cfg = runtime::config(&root);
    let rel = cfg["modes"][&mode]["prompt"].as_str().ok_or("no prompt configured")?.to_string();
    std::fs::read_to_string(root.join(rel)).map_err(|e| e.to_string())
}

/// Stream a chat turn; tokens arrive as `chat-event` events tagged with `id`.
#[tauri::command]
fn chat_stream(app: tauri::AppHandle, id: String, mode: String, messages: serde_json::Value) -> Result<(), String> {
    let root = root_or_err()?;
    std::thread::spawn(move || runtime::chat(app, root, id, mode, messages));
    Ok(())
}

/// Write captured mic WAV bytes under `workspaces/audio-engine/cache/mic` for `audio-engine` ASR.
#[tauri::command]
fn write_temp_wav(bytes: Vec<u8>) -> Result<String, String> {
    if bytes.is_empty() || bytes.len() > 16 * 1024 * 1024 {
        return Err("audio clip empty or exceeds 16 MB".into());
    }
    let root = root_or_err()?;
    let dir = root.join("workspaces").join("audio-engine").join("cache").join("mic");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    // Best-effort cleanup of mic temp files older than 1 hour.
    if let Ok(entries) = std::fs::read_dir(&dir) {
        let now = std::time::SystemTime::now();
        for ent in entries.flatten() {
            if let Ok(meta) = ent.metadata() {
                if let Ok(age) = meta.modified().and_then(|m| now.duration_since(m).map_err(|_| std::io::Error::other("clock"))) {
                    if age.as_secs() > 3600 {
                        let _ = std::fs::remove_file(ent.path());
                    }
                }
            }
        }
    }
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let path = dir.join(format!("mic_{ms}.wav"));
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path.display().to_string())
}

/// Read a generated audio file strictly inside `workspaces/audio-engine` for in-app playback.
#[tauri::command]
fn read_audio_wav(path: String) -> Result<Vec<u8>, String> {
    let root = root_or_err()?;
    let allowed = root
        .join("workspaces")
        .join("audio-engine")
        .canonicalize()
        .map_err(|e| format!("audio workspace missing: {e}"))?;
    let target = Path::new(path.trim())
        .canonicalize()
        .map_err(|e| format!("audio file unreadable: {e}"))?;
    if !target.starts_with(&allowed) {
        return Err("refusing to read audio outside workspaces/audio-engine".into());
    }
    let meta = std::fs::metadata(&target).map_err(|e| e.to_string())?;
    if meta.len() > 32 * 1024 * 1024 {
        return Err("audio file exceeds 32 MB playback limit".into());
    }
    std::fs::read(&target).map_err(|e| e.to_string())
}

#[tauri::command]
fn chat_cancel(id: String) {
    runtime::cancel(&id);
}

/// Evict all workers/modules through Core (`/v1/shutdown`) and sweep any stragglers via `scripts/stop.ps1`.
fn shutdown_fabric(root: &Path) {
    if probe(11440, "/health").ok {
        let _ = request(11440, "POST", "/v1/shutdown", "{}", 25_000);
        for _ in 0..20 {
            if !probe(11440, "/health").ok {
                break;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    }
    // Fallback sweep if Core or any orphaned module port is still alive.
    let still_up = [11440u16, 11442, 11460, 11461, 11470, 11465, 11437, 11497]
        .iter()
        .any(|p| connect_check(*p));
    if still_up {
        let stop_ps1 = root.join("scripts").join("stop.ps1");
        if stop_ps1.exists() {
            let shell = if cfg!(windows) { "powershell" } else { "pwsh" };
            let mut c = Command::new(shell);
            c.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"])
                .arg(&stop_ps1)
                .current_dir(root)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                const CREATE_NO_WINDOW: u32 = 0x0800_0000;
                c.creation_flags(CREATE_NO_WINDOW);
            }
            let _ = c.status();
        }
    }
}

fn connect_check(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, Duration::from_millis(120)).is_ok()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    runtime::spawn_heartbeat();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            boot_steps,
            fabric_root,
            start_fabric,
            probe_local,
            local_request,
            mem_request,
            runtime_ensure,
            runtime_active,
            runtime_config,
            get_prompt,
            chat_stream,
            chat_cancel,
            write_temp_wav,
            read_audio_wav,
            mcp_rpc,
            mcp_stop,
            mcp_running,
            registry_files
        ])
        .build(tauri::generate_context!())
        .expect("error while building Jarvis")
        .run(|_app, event| {
            if let tauri::RunEvent::Exit = event {
                mcp::shutdown_all();
                if let Some(root) = jarvis_root() {
                    runtime::release_all(&root);
                    shutdown_fabric(&root);
                }
            }
        });
}
