//! Local MCP bridge: one HTTP endpoint (`POST /mcp`) on loopback that lets
//! agents call Backstage tools.
//!
//! Security model (every request passes `guard` before any handler runs):
//! 1. The bridge only listens while the user has turned on its own setting
//!    (`mcp_bridge_enabled`, off by default). Nothing else starts it.
//! 2. `Host` must be `127.0.0.1:<port>` or `localhost:<port>` (defeats DNS
//!    rebinding: a rebound hostname still sends its own name in `Host`).
//! 3. `Origin`, when present, must be on `ALLOWED_ORIGINS` (browsers always
//!    send it on cross-origin POSTs; MCP clients do not send it).
//! 4. `Authorization: Bearer <token>` must match the per-install token or a
//!    live in-app session token. Compared in constant time.
//! 5. The body must be `application/json` and at most `MAX_BODY_BYTES`.
//!
//! No CORS header is ever sent, so a web page can neither preflight a request
//! with an `Authorization` header nor read a reply.

use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Duration;

use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Request, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::{Extension, Router};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use tauri::{AppHandle, Emitter, Manager, State as TauriState};
use tauri_plugin_store::StoreExt;

use crate::tools::{self, lock, ToolsState};

pub use crate::tools::Caller;

pub const DEFAULT_PORT: u16 = 37842;
const SETTINGS_STORE: &str = "settings.json";
/// The bridge's own switch in Settings > MCP bridge. Keep in sync with the
/// `mcpBridgeEnabled` key in `FIELDS` of `use-app-settings-store.ts`.
const FEATURE_FLAG_FIELD: &str = "mcp_bridge_enabled";
const PORT_FIELD: &str = "mcp_port";
const TOKEN_STORAGE_KEY: &str = "mcp_bridge_token";
/// Length of 32 bytes in unpadded base64url (what `http_auth::valid_token`
/// accepts).
#[cfg(test)]
const TOKEN_CHARS: usize = 43;
const MAX_PRESENTED_TOKEN_CHARS: usize = 256;
const MAX_BODY_BYTES: usize = 8 * 1024 * 1024;
const MAX_BATCH_MESSAGES: usize = 32;
const BIND_ATTEMPTS: u32 = 6;
const BIND_RETRY_MS: u64 = 300;
const STOP_POLL_MS: u64 = 200;
const STATUS_EVENT: &str = "mcp-bridge-status";

/// Newest first. The bridge answers plain JSON to every POST and has no
/// server-to-client stream, which all three revisions allow.
const SUPPORTED_PROTOCOL_VERSIONS: &[&str] = &["2025-06-18", "2025-03-26", "2024-11-05"];

/// Origins that may call the bridge from a browser context. Empty on purpose:
/// the Backstage webview talks to Rust through Tauri commands, never through
/// this port, and MCP clients send no `Origin`. Every Tauri app shares the
/// origin `tauri://localhost`, so listing it would admit other apps' webviews.
const ALLOWED_ORIGINS: &[&str] = &[];

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BridgeStatus {
    /// "stopped" | "starting" | "running" | "error"
    pub state: String,
    pub port: u16,
    pub error: Option<String>,
    /// False when the token could not be written to secure storage and only
    /// lives in memory for this run.
    pub token_persisted: bool,
}

struct Running {
    port: u16,
    stop: Arc<AtomicBool>,
    enabled: Arc<AtomicBool>,
}

struct Inner {
    token: RwLock<Option<String>>,
    token_persisted: AtomicBool,
    /// SHA-256 of each live in-app session token, mapped to a label.
    sessions: Mutex<HashMap<[u8; 32], String>>,
    status: Mutex<BridgeStatus>,
    running: Mutex<Option<Running>>,
    generation: AtomicU64,
}

/// Owns the token and the lifecycle of the listener. Lives in Tauri state.
#[derive(Clone)]
pub struct BridgeManager {
    inner: Arc<Inner>,
}

impl Default for BridgeManager {
    fn default() -> Self {
        Self::new()
    }
}

impl BridgeManager {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Inner {
                token: RwLock::new(None),
                token_persisted: AtomicBool::new(false),
                sessions: Mutex::new(HashMap::new()),
                status: Mutex::new(BridgeStatus {
                    state: "stopped".to_string(),
                    port: DEFAULT_PORT,
                    error: None,
                    token_persisted: false,
                }),
                running: Mutex::new(None),
                generation: AtomicU64::new(0),
            }),
        }
    }

    /// The per-install token. Loaded from secure storage on first use and
    /// created there when missing or malformed.
    pub fn token(&self) -> String {
        {
            let guard = self
                .inner
                .token
                .read()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if let Some(token) = guard.as_ref() {
                return token.clone();
            }
        }
        let mut guard = self
            .inner
            .token
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(token) = guard.as_ref() {
            return token.clone();
        }
        let (token, persisted) = load_or_create_token();
        self.inner.token_persisted.store(persisted, Ordering::SeqCst);
        *guard = Some(token.clone());
        token
    }

    /// Replaces the per-install token. The old token stops working with the
    /// next request. In-app session tokens are not affected.
    pub fn rotate_token(&self) -> Result<String, String> {
        let storage = crate::secure_storage::get_secure_storage()
            .ok_or_else(|| "Secure storage not initialized".to_string())?;
        let fresh = generate_token();
        storage
            .store(TOKEN_STORAGE_KEY, &fresh)
            .map_err(|e| format!("Could not save the new token: {e}"))?;
        let mut guard = self
            .inner
            .token
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        *guard = Some(fresh.clone());
        self.inner.token_persisted.store(true, Ordering::SeqCst);
        Ok(fresh)
    }

    /// Creates a token for one in-app agent session. Revoke it when the
    /// session ends.
    pub fn mint_session_token(&self, label: &str) -> String {
        let token = generate_token();
        lock(&self.inner.sessions).insert(sha256(token.as_bytes()), label.to_string());
        token
    }

    pub fn revoke_session_token(&self, token: &str) {
        lock(&self.inner.sessions).remove(&sha256(token.as_bytes()));
    }

    /// Maps a presented bearer token to a caller, or `None` when it matches
    /// nothing. Both sides are hashed first, so the comparison leaks neither
    /// the length nor a prefix of the real token.
    fn authenticate(&self, presented: &str) -> Option<Caller> {
        let presented_digest = sha256(presented.as_bytes());
        let expected_digest = sha256(self.token().as_bytes());
        if constant_time_eq(&presented_digest, &expected_digest) {
            return Some(Caller::External);
        }
        let label = {
            let sessions = lock(&self.inner.sessions);
            sessions.get(&presented_digest).cloned()
        };
        label.map(|label| Caller::InApp { label })
    }

    pub fn status(&self) -> BridgeStatus {
        let mut status = lock(&self.inner.status).clone();
        status.token_persisted = self.inner.token_persisted.load(Ordering::SeqCst);
        status
    }

    /// The port of the listener when it is up, for callers that hand the
    /// bridge URL to an agent.
    pub fn running_port(&self) -> Option<u16> {
        let status = lock(&self.inner.status);
        if status.state == "running" {
            Some(status.port)
        } else {
            None
        }
    }

    fn set_status(
        &self,
        app: &AppHandle,
        generation: u64,
        state: &str,
        port: u16,
        error: Option<String>,
    ) {
        if self.inner.generation.load(Ordering::SeqCst) != generation {
            // A newer start or stop owns the status now.
            return;
        }
        {
            let mut status = lock(&self.inner.status);
            status.state = state.to_string();
            status.port = port;
            status.error = error;
        }
        let _ = app.emit(STATUS_EVENT, self.status());
    }

    fn clear_running(&self, generation: u64) {
        if self.inner.generation.load(Ordering::SeqCst) == generation {
            lock(&self.inner.running).take();
        }
    }

    /// Starts the listener on the configured port. Does nothing when it is
    /// already up on that port; moves it when the port changed.
    pub fn start(&self, app: &AppHandle) -> BridgeStatus {
        let port = configured_port(app);
        let generation;
        let stop = Arc::new(AtomicBool::new(false));
        let enabled = Arc::new(AtomicBool::new(true));
        {
            let mut running = lock(&self.inner.running);
            let same_port = running
                .as_ref()
                .map(|current| current.port == port)
                .unwrap_or(false);
            if same_port {
                return self.status();
            }
            if let Some(current) = running.take() {
                current.enabled.store(false, Ordering::SeqCst);
                current.stop.store(true, Ordering::SeqCst);
            }
            // Make sure a token exists before the first request can arrive.
            let _ = self.token();
            generation = self.inner.generation.fetch_add(1, Ordering::SeqCst) + 1;
            *running = Some(Running {
                port,
                stop: stop.clone(),
                enabled: enabled.clone(),
            });
        }
        self.set_status(app, generation, "starting", port, None);

        let manager = self.clone();
        let app_handle = app.clone();
        tauri::async_runtime::spawn(async move {
            serve(manager, app_handle, port, generation, stop, enabled).await;
        });
        self.status()
    }

    /// Stops the listener. Requests on connections that are still open are
    /// refused from this moment on, and every in-app session token dies.
    pub fn stop(&self, app: &AppHandle) -> BridgeStatus {
        let taken = lock(&self.inner.running).take();
        let generation = self.inner.generation.fetch_add(1, Ordering::SeqCst) + 1;
        let port = match taken {
            Some(running) => {
                running.enabled.store(false, Ordering::SeqCst);
                running.stop.store(true, Ordering::SeqCst);
                running.port
            }
            None => configured_port(app),
        };
        lock(&self.inner.sessions).clear();
        self.set_status(app, generation, "stopped", port, None);
        self.status()
    }
}

/// 32 random bytes from the OS, unpadded base64url. One generator and one
/// format check for the whole bridge: the ones from `http_auth` (#24).
fn generate_token() -> String {
    crate::http_auth::new_token()
}

fn is_well_formed_token(token: &str) -> bool {
    crate::http_auth::valid_token(token)
}

/// Returns the token and whether it is safely on disk.
fn load_or_create_token() -> (String, bool) {
    let Some(storage) = crate::secure_storage::get_secure_storage() else {
        return (generate_token(), false);
    };
    if let Ok(Some(existing)) = storage.retrieve(TOKEN_STORAGE_KEY) {
        if is_well_formed_token(&existing) {
            return (existing, true);
        }
    }
    let fresh = generate_token();
    let persisted = storage.store(TOKEN_STORAGE_KEY, &fresh).is_ok();
    (fresh, persisted)
}

fn sha256(bytes: &[u8]) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = [0u8; 32];
    out.copy_from_slice(&digest);
    out
}

/// Constant-time compare from `subtle`, the same primitive `http_auth` uses.
fn constant_time_eq(a: &[u8; 32], b: &[u8; 32]) -> bool {
    bool::from(a.ct_eq(b))
}

/// Port from `BACKSTAGE_HTTP_PORT`, else settings, else the default.
pub fn configured_port(app: &AppHandle) -> u16 {
    std::env::var("BACKSTAGE_HTTP_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .or_else(|| {
            let store = app.store(SETTINGS_STORE).ok()?;
            store
                .get(PORT_FIELD)
                .and_then(|v| v.as_u64())
                .and_then(|n| u16::try_from(n).ok())
        })
        .unwrap_or(DEFAULT_PORT)
}

/// Whether the user turned the bridge on in Settings.
pub fn feature_enabled(app: &AppHandle) -> bool {
    let stored = app
        .store(SETTINGS_STORE)
        .ok()
        .and_then(|store| store.get(FEATURE_FLAG_FIELD));
    switch_is_on(stored.as_ref())
}

/// Only a stored `true` turns the bridge on. A missing key (every install
/// that never touched the switch), a damaged value or any other setting,
/// such as the retired `experimental_features_enabled`, keeps it off.
fn switch_is_on(stored: Option<&Value>) -> bool {
    matches!(stored, Some(Value::Bool(true)))
}

fn host_allowed(host: &str, port: u16) -> bool {
    let host = host.trim().to_ascii_lowercase();
    host == format!("127.0.0.1:{port}") || host == format!("localhost:{port}")
}

fn origin_allowed(origin: &str) -> bool {
    let origin = origin.trim();
    ALLOWED_ORIGINS
        .iter()
        .any(|allowed| allowed.eq_ignore_ascii_case(origin))
}

/// The token of a single well-formed `Authorization: Bearer` header.
fn bearer_token(headers: &HeaderMap) -> Option<&str> {
    let mut values = headers.get_all(header::AUTHORIZATION).iter();
    let first = values.next()?;
    if values.next().is_some() {
        return None;
    }
    let raw = first.to_str().ok()?;
    let (scheme, rest) = raw.split_once(' ')?;
    if !scheme.eq_ignore_ascii_case("bearer") {
        return None;
    }
    let token = rest.trim();
    if token.is_empty() || token.len() > MAX_PRESENTED_TOKEN_CHARS {
        return None;
    }
    Some(token)
}

fn is_json_content_type(headers: &HeaderMap) -> bool {
    headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|v| {
            v.split(';')
                .next()
                .unwrap_or("")
                .trim()
                .eq_ignore_ascii_case("application/json")
        })
        .unwrap_or(false)
}

fn negotiate_protocol_version(requested: Option<&str>) -> &'static str {
    requested
        .and_then(|wanted| {
            SUPPORTED_PROTOCOL_VERSIONS
                .iter()
                .find(|supported| **supported == wanted)
                .copied()
        })
        .unwrap_or(SUPPORTED_PROTOCOL_VERSIONS[0])
}

fn json_response(status: StatusCode, body: &Value) -> Response {
    let mut response = (status, body.to_string()).into_response();
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json"),
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn reject(status: StatusCode, message: &str) -> Response {
    json_response(status, &json!({ "error": message }))
}

fn accepted() -> Response {
    StatusCode::ACCEPTED.into_response()
}

#[derive(Clone)]
struct Shared {
    manager: BridgeManager,
    app: AppHandle,
    port: u16,
    enabled: Arc<AtomicBool>,
}

/// Runs before every route and before the fallback. Order matters: the cheap
/// structural checks come first so an unauthenticated caller learns nothing
/// about the token.
async fn guard(State(shared): State<Shared>, mut request: Request, next: Next) -> Response {
    if !shared.enabled.load(Ordering::SeqCst) {
        return reject(StatusCode::SERVICE_UNAVAILABLE, "The Backstage bridge is off");
    }

    let host_ok = {
        let mut hosts = request.headers().get_all(header::HOST).iter();
        match (hosts.next(), hosts.next()) {
            (Some(host), None) => host
                .to_str()
                .map(|h| host_allowed(h, shared.port))
                .unwrap_or(false),
            _ => false,
        }
    };
    if !host_ok {
        return reject(StatusCode::FORBIDDEN, "Host not allowed");
    }

    for origin in request.headers().get_all(header::ORIGIN).iter() {
        let allowed = origin.to_str().map(origin_allowed).unwrap_or(false);
        if !allowed {
            return reject(StatusCode::FORBIDDEN, "Origin not allowed");
        }
    }

    let caller = bearer_token(request.headers()).and_then(|token| shared.manager.authenticate(token));
    let Some(caller) = caller else {
        let mut response = reject(StatusCode::UNAUTHORIZED, "Missing or wrong bearer token");
        response.headers_mut().insert(
            header::WWW_AUTHENTICATE,
            HeaderValue::from_static("Bearer realm=\"backstage\""),
        );
        return response;
    };

    request.extensions_mut().insert(caller);
    next.run(request).await
}

fn rpc_result(id: &Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

fn rpc_error(id: &Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

/// Handles one JSON-RPC message. `None` means "nothing to send back"
/// (a notification or a stray response).
async fn handle_message(shared: &Shared, caller: &Caller, message: Value) -> Option<Value> {
    let Some(object) = message.as_object() else {
        return Some(rpc_error(&Value::Null, -32600, "Invalid request"));
    };
    let Some(method) = object.get("method").and_then(|m| m.as_str()) else {
        // A response to a request we never sent, or garbage without a method.
        if object.contains_key("result") || object.contains_key("error") {
            return None;
        }
        return Some(rpc_error(&Value::Null, -32600, "Invalid request"));
    };
    let id = match object.get("id") {
        // No id: a notification. It never gets a body and never runs a tool.
        None => return None,
        Some(Value::String(text)) => Value::String(text.clone()),
        Some(Value::Number(number)) => Value::Number(number.clone()),
        Some(_) => return Some(rpc_error(&Value::Null, -32600, "Invalid request id")),
    };
    let params = object.get("params").cloned().unwrap_or(Value::Null);

    let reply = match method {
        "initialize" => {
            let requested = params.get("protocolVersion").and_then(|v| v.as_str());
            rpc_result(
                &id,
                json!({
                    "protocolVersion": negotiate_protocol_version(requested),
                    "capabilities": { "tools": { "listChanged": false } },
                    "serverInfo": {
                        "name": "backstage",
                        "title": "Backstage",
                        "version": env!("CARGO_PKG_VERSION")
                    }
                }),
            )
        }
        "ping" => rpc_result(&id, json!({})),
        "tools/list" => {
            let listed = shared
                .app
                .try_state::<ToolsState>()
                .map(|state| state.mcp_tool_list())
                .unwrap_or_else(|| json!([]));
            rpc_result(&id, json!({ "tools": listed }))
        }
        "tools/call" => {
            let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let arguments = match params.get("arguments") {
                None | Some(Value::Null) => json!({}),
                Some(Value::Object(map)) => Value::Object(map.clone()),
                Some(_) => {
                    return Some(rpc_error(&id, -32602, "Tool arguments must be an object"));
                }
            };
            // Unknown names are a protocol error. Every other failure
            // (bad arguments, refused, timed out, the tool's own error) is
            // an `isError` result, as MCP asks.
            match tools::dispatch(&shared.app, caller, name, arguments).await {
                Ok(outcome) => rpc_result(&id, outcome.to_mcp()),
                Err(tools::UnknownTool) => {
                    // The name is echoed only when it is short and plain.
                    let shown: String = name
                        .chars()
                        .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
                        .take(64)
                        .collect();
                    rpc_error(&id, -32602, &format!("Unknown tool: {shown}"))
                }
            }
        }
        other => rpc_error(&id, -32601, &format!("Method not found: {other}")),
    };
    Some(reply)
}

/// `POST /mcp`. One JSON-RPC message, or a batch (allowed by the 2025-03-26
/// revision). Notifications are answered with 202 and no body.
///
/// The `MCP-Protocol-Version` request header is not enforced: clients differ
/// in what they send before and after `initialize`, and nothing here depends
/// on it.
async fn handle_mcp(
    State(shared): State<Shared>,
    Extension(caller): Extension<Caller>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    if !is_json_content_type(&headers) {
        return reject(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "Content-Type must be application/json",
        );
    }
    let parsed: Value = match serde_json::from_slice(&body) {
        Ok(value) => value,
        Err(_) => {
            return json_response(
                StatusCode::BAD_REQUEST,
                &rpc_error(&Value::Null, -32700, "Parse error"),
            );
        }
    };

    match parsed {
        Value::Array(messages) => {
            if messages.is_empty() || messages.len() > MAX_BATCH_MESSAGES {
                return json_response(
                    StatusCode::BAD_REQUEST,
                    &rpc_error(&Value::Null, -32600, "Invalid batch"),
                );
            }
            let mut replies = Vec::new();
            for message in messages {
                if let Some(reply) = handle_message(&shared, &caller, message).await {
                    replies.push(reply);
                }
            }
            if replies.is_empty() {
                accepted()
            } else {
                json_response(StatusCode::OK, &Value::Array(replies))
            }
        }
        single => match handle_message(&shared, &caller, single).await {
            Some(reply) => json_response(StatusCode::OK, &reply),
            None => accepted(),
        },
    }
}

async fn not_found() -> Response {
    reject(StatusCode::NOT_FOUND, "Not found")
}

fn build_router(shared: Shared) -> Router {
    // `GET /mcp` and `DELETE /mcp` get 405 from the method router: the bridge
    // offers no server-to-client stream and keeps no session.
    Router::new()
        .route("/mcp", post(handle_mcp))
        .fallback(not_found)
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .layer(middleware::from_fn_with_state(shared.clone(), guard))
        .with_state(shared)
}

async fn wait_for_stop(stop: Arc<AtomicBool>) {
    while !stop.load(Ordering::SeqCst) {
        tokio::time::sleep(Duration::from_millis(STOP_POLL_MS)).await;
    }
}

/// Loopback only. Never bind 0.0.0.0 or `::` here.
fn listen_addr(port: u16) -> SocketAddr {
    SocketAddr::from(([127, 0, 0, 1], port))
}

async fn serve(
    manager: BridgeManager,
    app: AppHandle,
    port: u16,
    generation: u64,
    stop: Arc<AtomicBool>,
    enabled: Arc<AtomicBool>,
) {
    let addr = listen_addr(port);
    let mut attempt = 0u32;
    let listener = loop {
        match tokio::net::TcpListener::bind(addr).await {
            Ok(listener) => break listener,
            Err(err) => {
                attempt += 1;
                // A listener that was just told to stop may hold the port for
                // a moment; anything else is reported at once.
                let retry = err.kind() == std::io::ErrorKind::AddrInUse
                    && attempt < BIND_ATTEMPTS
                    && !stop.load(Ordering::SeqCst);
                if !retry {
                    enabled.store(false, Ordering::SeqCst);
                    manager.clear_running(generation);
                    manager.set_status(
                        &app,
                        generation,
                        "error",
                        port,
                        Some(format!("Could not listen on 127.0.0.1:{port}: {err}")),
                    );
                    return;
                }
                tokio::time::sleep(Duration::from_millis(BIND_RETRY_MS)).await;
            }
        }
    };
    if stop.load(Ordering::SeqCst) {
        return;
    }
    manager.set_status(&app, generation, "running", port, None);

    let shared = Shared {
        manager: manager.clone(),
        app: app.clone(),
        port,
        enabled: enabled.clone(),
    };
    let served = axum::serve(listener, build_router(shared))
        .with_graceful_shutdown(wait_for_stop(stop))
        .await;
    enabled.store(false, Ordering::SeqCst);
    if let Err(err) = served {
        manager.clear_running(generation);
        manager.set_status(
            &app,
            generation,
            "error",
            port,
            Some(format!("The bridge stopped: {err}")),
        );
    }
}

/// Called once at launch: the bridge comes up only when the feature is on.
pub fn start_if_enabled(app: &AppHandle, manager: &BridgeManager) {
    if feature_enabled(app) {
        manager.start(app);
    }
}

#[tauri::command]
pub fn mcp_bridge_status(manager: TauriState<'_, BridgeManager>) -> BridgeStatus {
    manager.status()
}

/// Turns the listener on or off. The settings page calls this right after it
/// saves the bridge switch, so the port closes the moment the user opts out.
/// A start request while the saved switch is off is treated as a stop: the
/// webview cannot open the port without the user's setting.
#[tauri::command]
pub fn mcp_bridge_set_enabled(
    app: AppHandle,
    manager: TauriState<'_, BridgeManager>,
    tools: TauriState<'_, ToolsState>,
    enabled: bool,
) -> BridgeStatus {
    if enabled && feature_enabled(&app) {
        manager.start(&app)
    } else {
        // Every "always allow" the user gave ends with the feature.
        tools.permissions().forget_grants();
        manager.stop(&app)
    }
}

#[tauri::command]
pub fn mcp_bridge_token_reveal(manager: TauriState<'_, BridgeManager>) -> String {
    manager.token()
}

#[tauri::command]
pub fn mcp_bridge_token_rotate(
    manager: TauriState<'_, BridgeManager>,
    tools: TauriState<'_, ToolsState>,
) -> Result<String, String> {
    let fresh = manager.rotate_token()?;
    // A new token is a new trust decision: earlier "always allow" answers
    // were given to whoever held the old one.
    tools.permissions().forget_grants();
    Ok(fresh)
}

/// Address and per-install token of the running bridge (#24's command, kept
/// for callers that want both at once). Refuses while the bridge is not
/// listening, so no client configuration is handed out for a closed port.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeConfiguration {
    pub url: String,
    pub token: String,
    pub configured_port: u16,
}

#[tauri::command]
pub fn mcp_bridge_configuration(
    app: AppHandle,
    manager: TauriState<'_, BridgeManager>,
) -> Result<BridgeConfiguration, String> {
    let port = manager
        .running_port()
        .ok_or_else(|| "MCP bridge is not listening".to_string())?;
    Ok(BridgeConfiguration {
        url: format!("http://127.0.0.1:{port}"),
        token: manager.token(),
        configured_port: configured_port(&app),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_stored_true_turns_the_bridge_on() {
        assert!(switch_is_on(Some(&json!(true))));
        assert!(!switch_is_on(None));
        assert!(!switch_is_on(Some(&json!(false))));
        assert!(!switch_is_on(Some(&json!("true"))));
        assert!(!switch_is_on(Some(&json!(1))));
        assert!(!switch_is_on(Some(&Value::Null)));
    }

    #[test]
    fn the_bridge_has_its_own_switch() {
        // The retired "experimental features" switch must never open the port.
        assert_eq!(FEATURE_FLAG_FIELD, "mcp_bridge_enabled");
        assert_ne!(FEATURE_FLAG_FIELD, "experimental_features_enabled");
    }

    #[test]
    fn the_listener_binds_127_0_0_1_only() {
        for port in [DEFAULT_PORT, 1024, 65535] {
            let addr = listen_addr(port);
            assert_eq!(addr.ip().to_string(), "127.0.0.1");
            assert_eq!(addr.port(), port);
        }
    }

    #[test]
    fn host_must_be_loopback_name_with_the_port() {
        assert!(host_allowed("127.0.0.1:37842", 37842));
        assert!(host_allowed("localhost:37842", 37842));
        assert!(host_allowed("LOCALHOST:37842", 37842));
        assert!(!host_allowed("127.0.0.1", 37842));
        assert!(!host_allowed("127.0.0.1:37843", 37842));
        assert!(!host_allowed("attacker.example:37842", 37842));
        assert!(!host_allowed("127.0.0.1.attacker.example:37842", 37842));
        assert!(!host_allowed("[::1]:37842", 37842));
        assert!(!host_allowed("", 37842));
    }

    #[test]
    fn no_browser_origin_is_allowed_by_default() {
        assert!(!origin_allowed("https://attacker.example"));
        assert!(!origin_allowed("http://localhost:37842"));
        assert!(!origin_allowed("tauri://localhost"));
        assert!(!origin_allowed("null"));
    }

    #[test]
    fn bearer_token_needs_one_well_formed_header() {
        let mut headers = HeaderMap::new();
        assert_eq!(bearer_token(&headers), None);
        headers.insert(header::AUTHORIZATION, HeaderValue::from_static("Bearer abc"));
        assert_eq!(bearer_token(&headers), Some("abc"));
        headers.insert(header::AUTHORIZATION, HeaderValue::from_static("bearer abc"));
        assert_eq!(bearer_token(&headers), Some("abc"));
        headers.insert(header::AUTHORIZATION, HeaderValue::from_static("Basic abc"));
        assert_eq!(bearer_token(&headers), None);
        headers.insert(header::AUTHORIZATION, HeaderValue::from_static("Bearer "));
        assert_eq!(bearer_token(&headers), None);
        headers.insert(header::AUTHORIZATION, HeaderValue::from_static("Bearer abc"));
        headers.append(header::AUTHORIZATION, HeaderValue::from_static("Bearer def"));
        assert_eq!(bearer_token(&headers), None);
    }

    #[test]
    fn generated_tokens_are_well_formed_and_differ() {
        let a = generate_token();
        let b = generate_token();
        assert!(is_well_formed_token(&a));
        assert!(is_well_formed_token(&b));
        assert_ne!(a, b);
        assert!(!is_well_formed_token("short"));
        assert!(!is_well_formed_token(&"=".repeat(TOKEN_CHARS)));
    }

    #[test]
    fn digest_comparison_matches_only_equal_input() {
        assert!(constant_time_eq(&sha256(b"token"), &sha256(b"token")));
        assert!(!constant_time_eq(&sha256(b"token"), &sha256(b"tokem")));
        assert!(!constant_time_eq(&sha256(b"token"), &sha256(b"")));
    }

    #[test]
    fn session_tokens_authenticate_until_revoked() {
        let manager = BridgeManager::new();
        // Pin a known install token so the test never touches secure storage.
        *manager.inner.token.write().unwrap() = Some("install-token".to_string());
        assert_eq!(manager.authenticate("install-token"), Some(Caller::External));
        assert_eq!(manager.authenticate("wrong"), None);
        let session = manager.mint_session_token("chat");
        assert_eq!(
            manager.authenticate(&session),
            Some(Caller::InApp {
                label: "chat".to_string()
            })
        );
        manager.revoke_session_token(&session);
        assert_eq!(manager.authenticate(&session), None);
    }

    #[test]
    fn protocol_version_is_ours_not_an_echo() {
        assert_eq!(negotiate_protocol_version(Some("2024-11-05")), "2024-11-05");
        assert_eq!(negotiate_protocol_version(Some("2025-06-18")), "2025-06-18");
        assert_eq!(negotiate_protocol_version(Some("1999-01-01")), "2025-06-18");
        assert_eq!(negotiate_protocol_version(None), "2025-06-18");
    }

    #[test]
    fn content_type_must_be_json() {
        let mut headers = HeaderMap::new();
        assert!(!is_json_content_type(&headers));
        headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/plain"));
        assert!(!is_json_content_type(&headers));
        headers.insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/json; charset=utf-8"),
        );
        assert!(is_json_content_type(&headers));
    }
}
