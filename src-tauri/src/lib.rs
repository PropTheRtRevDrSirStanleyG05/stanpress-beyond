//! StanPress Beyond by STANBEYOND — Tauri 2 shell.
//!
//! Command/event contract for the frontend is documented in `../NOTES.md`.
//! Pure logic (IA request building, MCP framing, static-server path guard,
//! file secret store) lives in [`logic`] and is unit-tested there.
//!
//! No lingering background processes: the MCP stdio child is killed on
//! `mcp_stdio_stop`, on replacement, on `Drop`, and on app exit
//! (`RunEvent::ExitRequested`/`Exit`); the Playground localhost server task
//! is aborted on stop and on app exit.

pub mod logic;

use std::collections::{BTreeMap, HashMap};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};

use logic::{
    android_asset_uri, build_ia_upload_request, content_type_for, decode_jsonrpc_line,
    encode_jsonrpc_line, ia_public_urls, parse_range_header, progress_percent, resolve_static_path,
    sanitize_ia_identifier, validate_external_url, validate_secret_key, FileSecretStore,
};

const SECRET_SERVICE: &str = "com.stanbeyond.stanpressbeyond";
const IA_PROGRESS_EVENT: &str = "ia-upload-progress";
const MCP_MESSAGE_EVENT: &str = "mcp-stdio-message";
const MCP_STDERR_EVENT: &str = "mcp-stdio-stderr";
const MCP_CLOSED_EVENT: &str = "mcp-stdio-closed";

// ---------------------------------------------------------------------------
// Shared state
// ---------------------------------------------------------------------------

type McpPending = Arc<Mutex<HashMap<String, tokio::sync::oneshot::Sender<serde_json::Value>>>>;

struct McpChild {
    child: Child,
    stdin: ChildStdin,
    command: String,
    pid: u32,
    /// Waiters for `mcp_stdio_request`, keyed by JSON-RPC id (stringified).
    pending: McpPending,
}

impl McpChild {
    /// Kill (not just close stdin) and reap, so nothing lingers after the
    /// app closes. Grandchildren spawned by the MCP server itself are the
    /// server's responsibility; we always kill the direct child.
    fn shutdown(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Drop for McpChild {
    fn drop(&mut self) {
        self.shutdown();
    }
}

struct PlaygroundServer {
    base_url: String,
    root: String,
    abort: tauri::async_runtime::JoinHandle<()>,
}

/// Where the bundled Playground assets live. Desktop: a real directory.
/// Android: inside the APK as assets (`asset://localhost/<prefix>/...`),
/// readable only through the fs plugin — `resource_dir()` there is that
/// URI prefix, not a filesystem path, so directory probing always fails
/// (v0.1.4 device bug). Serving from assets avoids extracting ~331 MB /
/// 2,455 files to app data on first boot.
#[derive(Clone)]
enum PlaygroundSource {
    Directory(PathBuf),
    AndroidAssets(String),
}

impl PlaygroundSource {
    fn label(&self) -> String {
        match self {
            PlaygroundSource::Directory(p) => p.to_string_lossy().into_owned(),
            PlaygroundSource::AndroidAssets(prefix) => format!("asset://localhost/{prefix}"),
        }
    }
}

#[derive(Default)]
struct AppState {
    /// MCP stdio children keyed by server id ("__default__" for the
    /// start/send/stop command trio).
    mcp: Mutex<HashMap<String, McpChild>>,
    playground: Mutex<Option<PlaygroundServer>>,
}

const MCP_DEFAULT_KEY: &str = "__default__";

fn stop_mcp(state: &AppState, key: &str) -> bool {
    if let Ok(mut guard) = state.mcp.lock() {
        if let Some(mut child) = guard.remove(key) {
            child.shutdown();
            return true;
        }
    }
    false
}

fn stop_all_mcp(state: &AppState) {
    if let Ok(mut guard) = state.mcp.lock() {
        for (_, mut child) in guard.drain() {
            child.shutdown();
        }
    }
}

fn stop_playground(state: &AppState) -> bool {
    if let Ok(mut guard) = state.playground.lock() {
        if let Some(server) = guard.take() {
            server.abort.abort();
            return true;
        }
    }
    false
}

fn cleanup_on_exit(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        stop_all_mcp(&state);
        stop_playground(&state);
    }
}

// ---------------------------------------------------------------------------
// Secrets: OS keyring on desktop, app-data file store on Android / fallback
// ---------------------------------------------------------------------------

fn fallback_store(app: &AppHandle) -> Result<FileSecretStore, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("cannot resolve app data dir: {e}"))?;
    Ok(FileSecretStore::new(dir.join("secrets.json")))
}

#[tauri::command]
fn secret_get(app: AppHandle, key: String) -> Result<Option<String>, String> {
    validate_secret_key(&key).map_err(|e| e.to_string())?;
    #[cfg(not(target_os = "android"))]
    {
        match keyring::Entry::new(SECRET_SERVICE, &key).and_then(|e| e.get_password()) {
            Ok(value) => return Ok(Some(value)),
            Err(keyring::Error::NoEntry) => {}
            Err(_) => {} // no keyring daemon etc. — fall through to file store
        }
    }
    fallback_store(&app)?.get(&key).map_err(|e| e.to_string())
}

#[tauri::command]
fn secret_set(app: AppHandle, key: String, value: String) -> Result<(), String> {
    validate_secret_key(&key).map_err(|e| e.to_string())?;
    #[cfg(not(target_os = "android"))]
    {
        if let Ok(entry) = keyring::Entry::new(SECRET_SERVICE, &key) {
            if entry.set_password(&value).is_ok() {
                return Ok(());
            }
        }
        // Keyring unavailable (e.g. headless Linux without Secret Service):
        // fall back to the 0600 app-data file rather than losing the secret.
    }
    fallback_store(&app)?
        .set(&key, &value)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn secret_delete(app: AppHandle, key: String) -> Result<bool, String> {
    validate_secret_key(&key).map_err(|e| e.to_string())?;
    let mut deleted = false;
    #[cfg(not(target_os = "android"))]
    {
        if let Ok(entry) = keyring::Entry::new(SECRET_SERVICE, &key) {
            deleted = entry.delete_credential().is_ok();
        }
    }
    let file_deleted = fallback_store(&app)?
        .delete(&key)
        .map_err(|e| e.to_string())?;
    Ok(deleted || file_deleted)
}

// ---------------------------------------------------------------------------
// Internet Archive streaming upload
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct IaUploadResult {
    url: String,
    details_url: String,
    status: u16,
    identifier: String,
    filename: String,
    bytes_uploaded: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct IaProgress {
    identifier: String,
    filename: String,
    sent: u64,
    total: u64,
    percent: f64,
}

/// Stream a local file to `https://s3.us.archive.org/<identifier>/<file>`
/// with `Authorization: LOW <access>:<secret>` and auto-make-bucket.
/// The file is read in 256 KiB chunks — never loaded whole into RAM — and
/// `ia-upload-progress` events fire per chunk.
#[tauri::command]
async fn ia_upload_file(
    app: AppHandle,
    file_path: String,
    identifier: String,
    remote_filename: Option<String>,
    access_key: String,
    secret_key: String,
    metadata: Option<BTreeMap<String, String>>,
) -> Result<IaUploadResult, String> {
    use tokio::io::AsyncReadExt;

    let path = PathBuf::from(&file_path);
    let filename = match remote_filename {
        Some(name) if !name.trim().is_empty() => name,
        _ => path
            .file_name()
            .and_then(|n| n.to_str())
            .map(|s| s.to_string())
            .ok_or_else(|| format!("cannot derive a file name from {file_path:?}"))?,
    };

    let file = tokio::fs::File::open(&path)
        .await
        .map_err(|e| format!("cannot open {file_path:?}: {e}"))?;
    let total = file
        .metadata()
        .await
        .map_err(|e| format!("cannot stat {file_path:?}: {e}"))?
        .len();

    let request = build_ia_upload_request(
        &identifier,
        &filename,
        &access_key,
        &secret_key,
        &metadata.unwrap_or_default(),
        Some(total),
        Some(content_type_for(&path)),
    )
    .map_err(|e| e.to_string())?;

    let emit_progress = |app: &AppHandle, sent: u64| {
        let _ = app.emit(
            IA_PROGRESS_EVENT,
            IaProgress {
                identifier: identifier.clone(),
                filename: filename.clone(),
                sent,
                total,
                percent: progress_percent(sent, total),
            },
        );
    };
    emit_progress(&app, 0);

    let stream_app = app.clone();
    let stream_identifier = identifier.clone();
    let stream_filename = filename.clone();
    let body_stream =
        futures_util::stream::try_unfold((file, 0u64), move |(mut file, mut sent)| {
            let app = stream_app.clone();
            let identifier = stream_identifier.clone();
            let filename = stream_filename.clone();
            async move {
                let mut buf = vec![0u8; 256 * 1024];
                let n = file.read(&mut buf).await?;
                if n == 0 {
                    return Ok::<_, std::io::Error>(None);
                }
                buf.truncate(n);
                sent += n as u64;
                let _ = app.emit(
                    IA_PROGRESS_EVENT,
                    IaProgress {
                        identifier,
                        filename,
                        sent,
                        total,
                        percent: progress_percent(sent, total),
                    },
                );
                Ok(Some((buf, (file, sent))))
            }
        });

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(30))
        // No total timeout: large media on slow uplinks must not be cut off.
        .user_agent(concat!("StanPressBeyond/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("cannot build HTTP client: {e}"))?;

    let mut builder = client
        .put(&request.url)
        .body(reqwest::Body::wrap_stream(body_stream));
    for (name, value) in &request.headers {
        builder = builder.header(name.as_str(), value.as_str());
    }

    let response = builder
        .send()
        .await
        .map_err(|e| format!("Internet Archive upload request failed: {e}"))?;
    let status = response.status();
    let body_text = response.text().await.unwrap_or_default();
    if !status.is_success() {
        let snippet: String = body_text.chars().take(2000).collect();
        return Err(format!(
            "Internet Archive upload failed (HTTP {}): {}",
            status.as_u16(),
            snippet.trim()
        ));
    }

    emit_progress(&app, total);
    let (url, details_url) = ia_public_urls(&identifier, &filename);
    Ok(IaUploadResult {
        url,
        details_url,
        status: status.as_u16(),
        identifier,
        filename,
        bytes_uploaded: total,
    })
}

#[tauri::command]
fn ia_sanitize_identifier(input: String) -> Result<String, String> {
    sanitize_ia_identifier(&input).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// MCP stdio (desktop only; Android/iOS return a clear error)
//
// Two contracts, one child registry:
//  * start/send/stop — event-driven (`mcp-stdio-message` events), one
//    default server.
//  * request/notify/close — the shape src/lib/mcp.ts StdioMcpTransport
//    expects: {server: McpServerConfig, payload: string}, request returns
//    the JSON-RPC response line, children keyed by server.id, spawned
//    lazily on first use.
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct McpStartResult {
    pid: u32,
    command: String,
}

/// Mirror of src/lib/types.ts McpServerConfig (unknown fields ignored).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct McpServerConfig {
    id: Option<String>,
    name: Option<String>,
    #[allow(dead_code)]
    transport: Option<String>,
    command: Option<String>,
    args: Option<Vec<String>>,
    env: Option<BTreeMap<String, String>>,
}

impl McpServerConfig {
    fn key(&self) -> String {
        self.id
            .clone()
            .filter(|s| !s.trim().is_empty())
            .or_else(|| self.name.clone().filter(|s| !s.trim().is_empty()))
            .unwrap_or_else(|| MCP_DEFAULT_KEY.to_string())
    }
    fn command(&self) -> Result<String, String> {
        self.command
            .clone()
            .filter(|c| !c.trim().is_empty())
            .ok_or_else(|| {
                "MCP server config has no command (stdio transport requires one)".to_string()
            })
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn spawn_mcp(
    app: &AppHandle,
    command: &str,
    args: Vec<String>,
    env: Option<BTreeMap<String, String>>,
    cwd: Option<String>,
) -> Result<McpChild, String> {
    if command.trim().is_empty() {
        return Err("MCP command must not be empty".into());
    }
    let mut cmd = Command::new(command);
    cmd.args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(env) = env {
        cmd.envs(env);
    }
    if let Some(cwd) = cwd {
        cmd.current_dir(cwd);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(unix)]
    {
        // Own process group so terminal signals aimed at the app don't hit
        // the server (and a future group-kill stays possible).
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("cannot start MCP server {command:?}: {e}"))?;
    let pid = child.id();
    let stdin = child.stdin.take().ok_or("MCP child has no stdin")?;
    let stdout = child.stdout.take().ok_or("MCP child has no stdout")?;
    let stderr = child.stderr.take().ok_or("MCP child has no stderr")?;
    let pending: McpPending = Arc::new(Mutex::new(HashMap::new()));

    // stdout: newline-delimited JSON-RPC. Responses with a registered
    // waiter resolve that `mcp_stdio_request`; everything is also emitted
    // as an `mcp-stdio-message` event for the event-driven contract.
    {
        let app = app.clone();
        let command_name = command.to_string();
        let pending = Arc::clone(&pending);
        std::thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines() {
                match line {
                    Ok(line) => match decode_jsonrpc_line(&line) {
                        Ok(Some(message)) => {
                            if let Some(id) = message.get("id") {
                                let waiter = pending
                                    .lock()
                                    .ok()
                                    .and_then(|mut map| map.remove(&id.to_string()));
                                if let Some(waiter) = waiter {
                                    let _ = waiter.send(message.clone());
                                }
                            }
                            let _ = app.emit(MCP_MESSAGE_EVENT, message);
                        }
                        Ok(None) => {}
                        Err(e) => {
                            let _ = app.emit(
                                MCP_STDERR_EVENT,
                                serde_json::json!({
                                    "line": format!("[stanpress] undecodable MCP stdout line ({e}): {line}")
                                }),
                            );
                        }
                    },
                    Err(_) => break,
                }
            }
            // Fail any waiters still blocked on this child.
            if let Ok(mut map) = pending.lock() {
                map.clear();
            }
            let _ = app.emit(
                MCP_CLOSED_EVENT,
                serde_json::json!({ "command": command_name, "pid": pid }),
            );
        });
    }
    // stderr: forwarded verbatim for the UI log pane.
    {
        let app = app.clone();
        std::thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines() {
                match line {
                    Ok(line) => {
                        let _ = app.emit(MCP_STDERR_EVENT, serde_json::json!({ "line": line }));
                    }
                    Err(_) => break,
                }
            }
        });
    }

    Ok(McpChild {
        child,
        stdin,
        command: command.to_string(),
        pid,
        pending,
    })
}

/// Ensure a child for `key` is running with this command; a different
/// command under the same key replaces (kills) the old child.
#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn ensure_mcp(
    app: &AppHandle,
    state: &AppState,
    key: &str,
    command: &str,
    args: Vec<String>,
    env: Option<BTreeMap<String, String>>,
    cwd: Option<String>,
) -> Result<u32, String> {
    {
        let guard = state
            .mcp
            .lock()
            .map_err(|_| "MCP state lock poisoned".to_string())?;
        if let Some(existing) = guard.get(key) {
            if existing.command == command {
                return Ok(existing.pid);
            }
        }
    }
    stop_mcp(state, key);
    let child = spawn_mcp(app, command, args, env, cwd)?;
    let pid = child.pid;
    let mut guard = state
        .mcp
        .lock()
        .map_err(|_| "MCP state lock poisoned".to_string())?;
    guard.insert(key.to_string(), child);
    Ok(pid)
}

fn mcp_write(state: &AppState, key: &str, line: &str) -> Result<(), String> {
    let mut guard = state
        .mcp
        .lock()
        .map_err(|_| "MCP state lock poisoned".to_string())?;
    let child = guard
        .get_mut(key)
        .ok_or("no MCP stdio server is running for this key; start it first")?;
    child
        .stdin
        .write_all(line.as_bytes())
        .and_then(|_| child.stdin.flush())
        .map_err(|e| format!("cannot write to MCP server stdin: {e}"))
}

fn mcp_remove_waiter(state: &AppState, key: &str, id: &str) {
    if let Ok(guard) = state.mcp.lock() {
        if let Some(child) = guard.get(key) {
            if let Ok(mut map) = child.pending.lock() {
                map.remove(id);
            }
        }
    }
}

#[tauri::command]
fn mcp_stdio_start(
    app: AppHandle,
    state: State<'_, AppState>,
    command: String,
    args: Option<Vec<String>>,
    env: Option<BTreeMap<String, String>>,
    cwd: Option<String>,
) -> Result<McpStartResult, String> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (app, state, command, args, env, cwd);
        Err("MCP stdio servers are desktop-only; use an HTTP/SSE MCP server on mobile".into())
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        // Restart semantics: always a fresh child for the default key.
        stop_mcp(&state, MCP_DEFAULT_KEY);
        let pid = ensure_mcp(
            &app,
            &state,
            MCP_DEFAULT_KEY,
            &command,
            args.unwrap_or_default(),
            env,
            cwd,
        )?;
        Ok(McpStartResult { pid, command })
    }
}

#[tauri::command]
fn mcp_stdio_send(state: State<'_, AppState>, message: serde_json::Value) -> Result<(), String> {
    let line = encode_jsonrpc_line(&message).map_err(|e| e.to_string())?;
    mcp_write(&state, MCP_DEFAULT_KEY, &line)
}

#[tauri::command]
fn mcp_stdio_stop(state: State<'_, AppState>) -> bool {
    stop_mcp(&state, MCP_DEFAULT_KEY)
}

/// src/lib contract: send one JSON-RPC request line, await the response
/// with the matching id (120 s timeout), return it as a JSON string.
/// The child for `server.id` is spawned lazily and kept alive across calls
/// until `mcp_stdio_close` or app exit.
#[tauri::command]
async fn mcp_stdio_request(
    app: AppHandle,
    state: State<'_, AppState>,
    server: McpServerConfig,
    payload: String,
) -> Result<String, String> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (app, state, server, payload);
        Err("MCP stdio servers are desktop-only; use an HTTP/SSE MCP server on mobile".into())
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let message: serde_json::Value = serde_json::from_str(payload.trim())
            .map_err(|e| format!("invalid JSON-RPC payload: {e}"))?;
        let id = message
            .get("id")
            .ok_or("mcp_stdio_request payload has no id; use mcp_stdio_notify")?
            .to_string();
        let line = encode_jsonrpc_line(&message).map_err(|e| e.to_string())?;
        let command = server.command()?;
        let key = server.key();
        ensure_mcp(
            &app,
            &state,
            &key,
            &command,
            server.args.clone().unwrap_or_default(),
            server.env.clone(),
            None,
        )?;

        // Register the waiter before writing, so a fast reply can't race us.
        let (tx, rx) = tokio::sync::oneshot::channel();
        {
            let guard = state
                .mcp
                .lock()
                .map_err(|_| "MCP state lock poisoned".to_string())?;
            let child = guard
                .get(&key)
                .ok_or("MCP server vanished before request")?;
            child
                .pending
                .lock()
                .map_err(|_| "MCP pending lock poisoned".to_string())?
                .insert(id.clone(), tx);
        }
        if let Err(e) = mcp_write(&state, &key, &line) {
            mcp_remove_waiter(&state, &key, &id);
            return Err(e);
        }
        match tokio::time::timeout(Duration::from_secs(120), rx).await {
            Ok(Ok(response)) => Ok(response.to_string()),
            Ok(Err(_)) => Err("MCP server closed before responding".into()),
            Err(_) => {
                mcp_remove_waiter(&state, &key, &id);
                Err("MCP stdio request timed out after 120s".into())
            }
        }
    }
}

#[tauri::command]
fn mcp_stdio_notify(
    app: AppHandle,
    state: State<'_, AppState>,
    server: McpServerConfig,
    payload: String,
) -> Result<(), String> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (app, state, server, payload);
        Err("MCP stdio servers are desktop-only; use an HTTP/SSE MCP server on mobile".into())
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let message: serde_json::Value = serde_json::from_str(payload.trim())
            .map_err(|e| format!("invalid JSON-RPC payload: {e}"))?;
        let line = encode_jsonrpc_line(&message).map_err(|e| e.to_string())?;
        let command = server.command()?;
        let key = server.key();
        ensure_mcp(
            &app,
            &state,
            &key,
            &command,
            server.args.clone().unwrap_or_default(),
            server.env.clone(),
            None,
        )?;
        mcp_write(&state, &key, &line)
    }
}

#[tauri::command]
fn mcp_stdio_close(state: State<'_, AppState>, server: McpServerConfig) -> bool {
    stop_mcp(&state, &server.key())
}

// ---------------------------------------------------------------------------
// Playground localhost static server (COOP/COEP for cross-origin isolation)
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PlaygroundServerInfo {
    base_url: String,
    root: String,
    running: bool,
}

fn playground_root_candidates(app: &AppHandle) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.join("playground"));
        candidates.push(resource_dir.join("wordpress"));
        candidates.push(resource_dir);
    }
    if let Ok(data_dir) = app.path().app_data_dir() {
        candidates.push(data_dir.join("playground"));
    }
    // Dev fallback: repo layout. The staged bundle
    // (scripts/stage-playground.mjs) lands in resources/playground.
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    if let Some(repo) = manifest_dir.parent() {
        candidates.push(repo.join("src-tauri").join("resources").join("playground"));
        candidates.push(repo.join("playground"));
    }
    candidates
}

/// Deterministic loopback port for the bundled Playground. OPFS and
/// Service Worker registrations are keyed by origin (scheme+host+PORT),
/// so an ephemeral port would orphan the persisted WordPress site on
/// every launch. 5400 specifically: @wp-playground/client validates
/// remoteUrl against an origin allowlist that includes
/// http://127.0.0.1:5400 (and bare localhost/127.0.0.1) but NOT
/// arbitrary loopback ports — 47821 was rejected at boot (QA
/// 2026-12-18). No fallback port is valid, so a busy 5400 is a clear
/// error instead of a silently broken editor.
const PLAYGROUND_PORTS: [u16; 1] = [5400];

/// Android only in practice: find which APK-asset prefix holds the
/// Playground bundle by reading `remote.html` through the fs plugin.
/// `bundle.resources` maps `resources/playground/` -> `playground/`, so
/// that prefix is expected; the others guard layout drift. Returns None
/// on desktop (asset:// reads simply fail there).
fn probe_android_asset_prefix(app: &AppHandle) -> Option<PlaygroundSource> {
    use tauri_plugin_fs::FsExt;
    for prefix in ["playground", "resources/playground", ""] {
        if let Some(uri) = android_asset_uri(prefix, "/remote.html") {
            if app.fs().read(PathBuf::from(&uri)).is_ok() {
                return Some(PlaygroundSource::AndroidAssets(prefix.to_string()));
            }
        }
    }
    None
}

/// Start (or return the already-running) static server for the bundled
/// WordPress Playground assets on `127.0.0.1:5400` (see
/// PLAYGROUND_PORTS). Serving over http://127.0.0.1 gives the Playground
/// iframe a secure context with Service Worker support, which the
/// `tauri://` custom
/// protocol cannot guarantee — especially in the Android WebView.
/// Pass `root` to override asset discovery.
#[tauri::command]
async fn playground_server_start(
    app: AppHandle,
    state: State<'_, AppState>,
    root: Option<String>,
) -> Result<PlaygroundServerInfo, String> {
    let source: PlaygroundSource = match root {
        Some(r) if !r.trim().is_empty() => {
            let p = PathBuf::from(&r);
            if !p.is_dir() {
                return Err(format!("playground root {r:?} is not a directory"));
            }
            let canonical = p
                .canonicalize()
                .map_err(|e| format!("cannot resolve playground root {p:?}: {e}"))?;
            PlaygroundSource::Directory(canonical)
        }
        _ => match playground_root_candidates(&app)
            .into_iter()
            .find(|p| p.join("remote.html").is_file())
        {
            Some(p) => {
                let canonical = p
                    .canonicalize()
                    .map_err(|e| format!("cannot resolve playground root {p:?}: {e}"))?;
                PlaygroundSource::Directory(canonical)
            }
            // Android: resources live in the APK as assets; probe the
            // known prefixes by actually reading remote.html through the
            // fs plugin (the only reader that resolves asset:// URIs).
            None => probe_android_asset_prefix(&app).ok_or_else(|| {
                "no bundled Playground assets found (looked for playground/remote.html \
                 in resources, app data, the dev repo layout, and Android APK \
                 assets; run scripts/stage-playground.mjs); pass `root` explicitly"
                    .to_string()
            })?,
        },
    };
    let root_label = source.label();

    {
        let guard = state
            .playground
            .lock()
            .map_err(|_| "playground state lock poisoned".to_string())?;
        if let Some(server) = guard.as_ref() {
            if server.root == root_label {
                return Ok(PlaygroundServerInfo {
                    base_url: server.base_url.clone(),
                    root: server.root.clone(),
                    running: true,
                });
            }
        }
    }
    stop_playground(&state);

    let mut listener = None;
    let mut last_err = None;
    for port in PLAYGROUND_PORTS {
        match tokio::net::TcpListener::bind(("127.0.0.1", port)).await {
            Ok(l) => {
                listener = Some(l);
                break;
            }
            Err(e) => last_err = Some(e),
        }
    }
    let listener = match listener {
        Some(l) => l,
        None => {
            return Err(format!(
                "port 5400 on 127.0.0.1 is already in use ({last_err:?}). \
                 StanPress Beyond needs that exact port for its bundled \
                 WordPress editor — close the other app using it (or a \
                 second StanPress Beyond window) and try again."
            ))
        }
    };
    let port = listener
        .local_addr()
        .map_err(|e| format!("cannot read playground server address: {e}"))?
        .port();
    let base_url = format!("http://127.0.0.1:{port}/");

    let serve_source = source.clone();
    let serve_app = app.clone();
    let handle = tauri::async_runtime::spawn(async move {
        loop {
            match listener.accept().await {
                Ok((stream, _peer)) => {
                    let source = serve_source.clone();
                    let app = serve_app.clone();
                    tokio::spawn(async move {
                        let _ = handle_static_connection(stream, source, Some(app)).await;
                    });
                }
                Err(_) => break,
            }
        }
    });

    let mut guard = state
        .playground
        .lock()
        .map_err(|_| "playground state lock poisoned".to_string())?;
    *guard = Some(PlaygroundServer {
        base_url: base_url.clone(),
        root: root_label.clone(),
        abort: handle,
    });
    Ok(PlaygroundServerInfo {
        base_url,
        root: root_label,
        running: true,
    })
}

#[tauri::command]
fn playground_server_stop(state: State<'_, AppState>) -> bool {
    stop_playground(&state)
}

#[tauri::command]
fn playground_server_status(state: State<'_, AppState>) -> PlaygroundServerInfo {
    match state.playground.lock() {
        Ok(guard) => match guard.as_ref() {
            Some(server) => PlaygroundServerInfo {
                base_url: server.base_url.clone(),
                root: server.root.clone(),
                running: true,
            },
            None => PlaygroundServerInfo {
                base_url: String::new(),
                root: String::new(),
                running: false,
            },
        },
        Err(_) => PlaygroundServerInfo {
            base_url: String::new(),
            root: String::new(),
            running: false,
        },
    }
}

async fn handle_static_connection(
    mut stream: tokio::net::TcpStream,
    source: PlaygroundSource,
    app: Option<AppHandle>,
) -> std::io::Result<()> {
    use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};

    // Read the request head (bounded, timed).
    let mut head = Vec::with_capacity(4096);
    let mut buf = [0u8; 4096];
    let read_head = async {
        loop {
            let n = stream.read(&mut buf).await?;
            if n == 0 {
                break;
            }
            head.extend_from_slice(&buf[..n]);
            if head.windows(4).any(|w| w == b"\r\n\r\n") || head.len() > 16 * 1024 {
                break;
            }
        }
        Ok::<_, std::io::Error>(())
    };
    if tokio::time::timeout(Duration::from_secs(10), read_head)
        .await
        .is_err()
    {
        return Ok(());
    }

    let head_text = String::from_utf8_lossy(&head);
    let mut lines = head_text.lines();
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let raw_path = parts.next().unwrap_or("/");
    let range_header = lines
        .filter_map(|l| l.split_once(':'))
        .find(|(name, _)| name.trim().eq_ignore_ascii_case("range"))
        .map(|(_, value)| value.trim().to_string());

    // Headers sent on every response, including errors. Deliberately NO
    // COOP/COEP: COEP require-corp on remote.html blocks the nested
    // scope:<site> iframe (its service-worker PHP response carries no
    // COEP), giving a white editor — reproduced in qa-webview
    // 2026-12-18 (ERR_BLOCKED_BY_RESPONSE). Upstream Playground converts
    // COEP/COOP to Document-Isolation-Policy inside its service worker;
    // the host shell is not cross-origin isolated either way, and the
    // Asyncify/SW runtime does not need SharedArrayBuffer. CORP
    // cross-origin + ACAO let the app shell embed and fetch from it.
    // The server only ever binds 127.0.0.1.
    const ISOLATION_HEADERS: &str = "Cross-Origin-Resource-Policy: cross-origin\r\n\
        Access-Control-Allow-Origin: *\r\n\
        Cache-Control: no-cache\r\n\
        Connection: close\r\n";

    async fn respond_text(
        stream: &mut tokio::net::TcpStream,
        status: &str,
        body: &str,
        isolation: &str,
    ) -> std::io::Result<()> {
        use tokio::io::AsyncWriteExt;
        let response = format!(
            "HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\n{isolation}\r\n{body}",
            body.len()
        );
        stream.write_all(response.as_bytes()).await
    }

    if method != "GET" && method != "HEAD" {
        return respond_text(
            &mut stream,
            "405 Method Not Allowed",
            "method not allowed",
            ISOLATION_HEADERS,
        )
        .await;
    }

    // Android APK assets: read through the fs plugin (asset:// URIs are
    // not filesystem paths) and serve from memory with range slicing.
    // Largest bundle file is ~31 MB; per-request reads are bounded by it.
    if let PlaygroundSource::AndroidAssets(prefix) = &source {
        use tauri_plugin_fs::FsExt;
        let Some(uri) = android_asset_uri(prefix, raw_path) else {
            return respond_text(&mut stream, "403 Forbidden", "forbidden", ISOLATION_HEADERS)
                .await;
        };
        let Some(app) = app.clone() else {
            return respond_text(
                &mut stream,
                "500 Internal Server Error",
                "asset reader unavailable",
                ISOLATION_HEADERS,
            )
            .await;
        };
        let read_uri = uri.clone();
        let bytes = tokio::task::spawn_blocking(move || {
            app.fs().read(PathBuf::from(&read_uri)).or_else(|_| {
                // Directory without trailing slash -> its index.html.
                app.fs()
                    .read(PathBuf::from(format!("{read_uri}/index.html")))
            })
        })
        .await
        .ok()
        .and_then(|r| r.ok());
        let Some(bytes) = bytes else {
            return respond_text(&mut stream, "404 Not Found", "not found", ISOLATION_HEADERS)
                .await;
        };
        let file_len = bytes.len() as u64;
        let range = range_header
            .as_deref()
            .and_then(|h| parse_range_header(h, file_len));
        let (start, end, status) = match range {
            Some((s, e)) => (s, e, "206 Partial Content"),
            None if file_len == 0 => (0, 0, "200 OK"),
            None => (0, file_len - 1, "200 OK"),
        };
        let body: &[u8] = if file_len == 0 {
            &[]
        } else {
            &bytes[start as usize..=end as usize]
        };
        let mut head = format!(
            "HTTP/1.1 {status}\r\nContent-Type: {}\r\nContent-Length: {}\r\nAccept-Ranges: bytes\r\n{ISOLATION_HEADERS}",
            content_type_for(std::path::Path::new(&uri)),
            body.len()
        );
        if range.is_some() {
            head.push_str(&format!(
                "Content-Range: bytes {start}-{end}/{file_len}\r\n"
            ));
        }
        head.push_str("\r\n");
        stream.write_all(head.as_bytes()).await?;
        if method != "HEAD" && !body.is_empty() {
            stream.write_all(body).await?;
        }
        return stream.flush().await;
    }
    let PlaygroundSource::Directory(root) = &source else {
        unreachable!("AndroidAssets handled above")
    };
    let root = root.clone();

    let Some(mut file_path) = resolve_static_path(&root, raw_path) else {
        return respond_text(&mut stream, "403 Forbidden", "forbidden", ISOLATION_HEADERS).await;
    };
    if file_path.is_dir() {
        file_path.push("index.html");
    }
    // Symlink-escape guard: the canonical target must stay under the root.
    let canonical = match file_path.canonicalize() {
        Ok(p) if p.starts_with(&root) && p.is_file() => p,
        _ => {
            return respond_text(&mut stream, "404 Not Found", "not found", ISOLATION_HEADERS)
                .await;
        }
    };

    let mut file = tokio::fs::File::open(&canonical).await?;
    let file_len = file.metadata().await?.len();
    let range = range_header
        .as_deref()
        .and_then(|h| parse_range_header(h, file_len));
    let (start, end, status) = match range {
        Some((s, e)) => (s, e, "206 Partial Content"),
        None if file_len == 0 => (0, 0, "200 OK"),
        None => (0, file_len - 1, "200 OK"),
    };
    let body_len = if file_len == 0 { 0 } else { end - start + 1 };

    let mut response_head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {}\r\nContent-Length: {body_len}\r\nAccept-Ranges: bytes\r\n{ISOLATION_HEADERS}",
        content_type_for(&canonical)
    );
    if range.is_some() {
        response_head.push_str(&format!(
            "Content-Range: bytes {start}-{end}/{file_len}\r\n"
        ));
    }
    response_head.push_str("\r\n");
    stream.write_all(response_head.as_bytes()).await?;

    if method == "HEAD" || body_len == 0 {
        return stream.flush().await;
    }
    file.seek(std::io::SeekFrom::Start(start)).await?;
    let mut remaining = body_len;
    let mut chunk = vec![0u8; 64 * 1024];
    while remaining > 0 {
        let to_read = remaining.min(chunk.len() as u64) as usize;
        let n = file.read(&mut chunk[..to_read]).await?;
        if n == 0 {
            break;
        }
        stream.write_all(&chunk[..n]).await?;
        remaining -= n as u64;
    }
    stream.flush().await
}

// ---------------------------------------------------------------------------
// Misc commands
// ---------------------------------------------------------------------------

#[tauri::command]
fn open_external(app: AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    validate_external_url(&url).map_err(|e| e.to_string())?;
    app.opener()
        .open_url(url.trim(), None::<&str>)
        .map_err(|e| format!("cannot open external URL: {e}"))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    name: String,
    version: String,
    identifier: String,
    platform: String,
    arch: String,
    debug: bool,
    mcp_stdio_supported: bool,
    secret_backend: String,
}

#[tauri::command]
fn app_info(app: AppHandle) -> AppInfo {
    AppInfo {
        name: app
            .config()
            .product_name
            .clone()
            .unwrap_or_else(|| "StanPress Beyond".into()),
        version: env!("CARGO_PKG_VERSION").to_string(),
        identifier: app.config().identifier.clone(),
        platform: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        debug: cfg!(debug_assertions),
        mcp_stdio_supported: cfg!(not(any(target_os = "android", target_os = "ios"))),
        secret_backend: if cfg!(target_os = "android") {
            "app-data-file".into()
        } else {
            "os-keyring (app-data-file fallback)".into()
        },
    }
}

#[derive(Debug, Deserialize)]
struct FileFilter {
    name: String,
    extensions: Vec<String>,
}

fn file_path_to_string(path: tauri_plugin_dialog::FilePath) -> Option<String> {
    path.as_path().map(|p| p.to_string_lossy().into_owned())
}

/// Native single-file picker (the dialog plugin also grants the picked path
/// to the fs plugin scope). Returns `null` when the user cancels.
#[tauri::command]
async fn pick_file(
    app: AppHandle,
    filters: Option<Vec<FileFilter>>,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    tauri::async_runtime::spawn_blocking(move || {
        let mut builder = app.dialog().file();
        for filter in filters.unwrap_or_default() {
            let exts: Vec<&str> = filter.extensions.iter().map(|s| s.as_str()).collect();
            builder = builder.add_filter(filter.name, &exts);
        }
        builder.blocking_pick_file().and_then(file_path_to_string)
    })
    .await
    .map_err(|e| format!("file picker failed: {e}"))
}

#[tauri::command]
async fn pick_files(
    app: AppHandle,
    filters: Option<Vec<FileFilter>>,
) -> Result<Vec<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    tauri::async_runtime::spawn_blocking(move || {
        let mut builder = app.dialog().file();
        for filter in filters.unwrap_or_default() {
            let exts: Vec<&str> = filter.extensions.iter().map(|s| s.as_str()).collect();
            builder = builder.add_filter(filter.name, &exts);
        }
        builder
            .blocking_pick_files()
            .unwrap_or_default()
            .into_iter()
            .filter_map(file_path_to_string)
            .collect::<Vec<_>>()
    })
    .await
    .map_err(|e| format!("file picker failed: {e}"))
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Android SAF folder import/export (document-tree picker +
    // persistable URI permissions); desktop uses dialog+fs instead.
    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_android_fs::init());
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    let app = builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_process::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            secret_get,
            secret_set,
            secret_delete,
            ia_upload_file,
            ia_sanitize_identifier,
            mcp_stdio_start,
            mcp_stdio_send,
            mcp_stdio_stop,
            mcp_stdio_request,
            mcp_stdio_notify,
            mcp_stdio_close,
            playground_server_start,
            playground_server_stop,
            playground_server_status,
            open_external,
            app_info,
            pick_file,
            pick_files,
        ])
        .build(tauri::generate_context!())
        .expect("error while building StanPress Beyond");

    app.run(|app_handle, event| match event {
        // Zero lingering background processes: kill the MCP child and abort
        // the Playground server as soon as exit begins (and again on Exit;
        // both are idempotent).
        RunEvent::ExitRequested { .. } | RunEvent::Exit => cleanup_on_exit(app_handle),
        _ => {}
    });
}

#[cfg(test)]
mod server_tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    async fn http_get(port: u16, path: &str, extra_headers: &str) -> String {
        let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
            .await
            .unwrap();
        let request = format!(
            "GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\n{extra_headers}Connection: close\r\n\r\n"
        );
        stream.write_all(request.as_bytes()).await.unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).await.unwrap();
        response
    }

    #[test]
    fn playground_ports_are_deterministic_and_distinct() {
        // OPFS/SW persistence is origin-keyed: the preferred port must
        // never drift between releases or persisted sites are orphaned.
        assert_eq!(PLAYGROUND_PORTS[0], 5400);
        let mut sorted = PLAYGROUND_PORTS.to_vec();
        sorted.sort_unstable();
        sorted.dedup();
        assert_eq!(sorted.len(), PLAYGROUND_PORTS.len());
        assert!(PLAYGROUND_PORTS.iter().all(|p| *p > 1024));
    }

    #[tokio::test]
    async fn playground_server_serves_with_isolation_headers_and_guards() {
        let root =
            std::env::temp_dir().join(format!("stanpress-playground-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("assets")).unwrap();
        std::fs::write(root.join("index.html"), "<h1>playground</h1>").unwrap();
        std::fs::write(root.join("assets/app.wasm"), b"\0asm1234567890").unwrap();
        let root = root.canonicalize().unwrap();

        let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
            .await
            .unwrap();
        let port = listener.local_addr().unwrap().port();
        let serve_root = root.clone();
        let server = tokio::spawn(async move {
            loop {
                let (stream, _) = listener.accept().await.unwrap();
                let root = serve_root.clone();
                tokio::spawn(async move {
                    let _ =
                        handle_static_connection(stream, PlaygroundSource::Directory(root), None)
                            .await;
                });
            }
        });

        let index = http_get(port, "/", "").await;
        assert!(index.starts_with("HTTP/1.1 200"), "{index}");
        assert!(
            !index.contains("Cross-Origin-Embedder-Policy"),
            "COEP breaks the nested scope iframe: {index}"
        );
        assert!(
            index.contains("Cross-Origin-Resource-Policy: cross-origin"),
            "{index}"
        );
        assert!(index.contains("<h1>playground</h1>"), "{index}");

        let traversal = http_get(port, "/%2e%2e/%2e%2e/etc/passwd", "").await;
        assert!(traversal.starts_with("HTTP/1.1 403"), "{traversal}");
        assert!(!traversal.contains("root:"), "{traversal}");

        let missing = http_get(port, "/nope.txt", "").await;
        assert!(missing.starts_with("HTTP/1.1 404"), "{missing}");

        let ranged = http_get(port, "/assets/app.wasm", "Range: bytes=0-3\r\n").await;
        assert!(ranged.starts_with("HTTP/1.1 206"), "{ranged}");
        assert!(ranged.contains("Content-Range: bytes 0-3/14"), "{ranged}");
        assert!(
            ranged.contains("Content-Type: application/wasm"),
            "{ranged}"
        );

        server.abort();
        let _ = std::fs::remove_dir_all(&root);
    }
}
