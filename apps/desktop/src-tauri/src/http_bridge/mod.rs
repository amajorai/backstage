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
//!
//! Where things are: this file holds the settings, the token owner and
//! listener lifecycle (`BridgeManager`) and the Tauri commands; `guard.rs`
//! the check before every handler; `rpc.rs` the MCP messages; `server.rs` the
//! listener; `token.rs` and `reply.rs` their helpers.

mod guard;
mod reply;
mod rpc;
mod server;
mod token;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, RwLock};

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, State as TauriState};
use tauri_plugin_store::StoreExt;

use crate::tools::{lock, ToolsState};

use server::serve;
use token::{constant_time_eq, generate_token, load_or_create_token, sha256, TOKEN_STORAGE_KEY};

pub use crate::tools::Caller;

pub const DEFAULT_PORT: u16 = 37842;
const SETTINGS_STORE: &str = "settings.json";
/// The bridge's own switch in Settings > MCP bridge. Keep in sync with the
/// `mcpBridgeEnabled` key in `FIELDS` of `use-app-settings-store.ts`.
const FEATURE_FLAG_FIELD: &str = "mcp_bridge_enabled";
const PORT_FIELD: &str = "mcp_port";
const STATUS_EVENT: &str = "mcp-bridge-status";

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

/// What the guard and the handlers of one listener share.
#[derive(Clone)]
struct Shared {
    manager: BridgeManager,
    app: AppHandle,
    port: u16,
    enabled: Arc<AtomicBool>,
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
#[path = "mod_tests.rs"]
mod tests;
