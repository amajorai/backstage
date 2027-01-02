//! One tool registry for every agent surface.
//!
//! The tools are declared once, in the JSON manifests under
//! `src-tauri/tools/`. Rust reads them here (`include_str!`), the webview
//! imports the same files (`src/lib/agent-tools/manifest.ts`), and a bun test
//! (`src/lib/agent-tools/__tests__/manifest.test.ts`) fails when a webview
//! tool has no handler or a handler has no manifest entry.
//!
//! Every call from an agent goes through `dispatch`:
//! 1. the tool must exist and its domain must be available in this build,
//! 2. the arguments are checked against the tool's `inputSchema`,
//! 3. the caller must be allowed to run a tool of this risk (`permissions`),
//! 4. the call runs in the webview (event `agent-tool-call`, answer through
//!    the `agent_tool_result` command) or in Rust (`rust_handler`),
//! 5. the call is written to the audit log (tool name and outcome only,
//!    never arguments or results).

pub mod files;
mod outcome;
pub mod permissions;
mod registry;
pub mod validate;

pub use outcome::*;
pub use registry::*;

use std::collections::{HashMap, HashSet};
use std::io::Write as _;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex, MutexGuard, OnceLock, RwLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State};

/// The manifest files, in listing order.
const MANIFESTS: &[&str] = &[
    include_str!("../../tools/image.json"),
    include_str!("../../tools/recording.json"),
    include_str!("../../tools/video.json"),
    include_str!("../../tools/style.json"),
    include_str!("../../tools/jobs.json"),
];

/// Highest manifest `schemaVersion` this build reads.
pub const MANIFEST_SCHEMA_VERSION: u32 = 1;

/// Domains whose tools always work. The others (`recording`, `video`, `style`) are
/// switched on by the webview once their code is part of the build and bound
/// (`agent_tools_set_domains`).
const ALWAYS_AVAILABLE_DOMAINS: &[&str] = &["image"];
const OPTIONAL_DOMAINS: &[&str] = &["recording", "video", "style"];
/// Listed only while at least one available tool is long running.
const JOBS_DOMAIN: &str = "jobs";

pub const TOOL_CALL_EVENT: &str = "agent-tool-call";

const MAX_IN_FLIGHT_CALLS: usize = 16;
const MIN_TIMEOUT_MS: u64 = 1_000;
const MAX_TIMEOUT_MS: u64 = 600_000;

const MAX_CONTENT_BLOCKS: usize = 16;
const MAX_TEXT_BYTES: usize = 1024 * 1024;
const MAX_IMAGE_BASE64_BYTES: usize = 4 * 1024 * 1024;
const MAX_RESULT_BYTES: usize = 6 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES: &[&str] = &["image/png", "image/jpeg", "image/webp"];

const AUDIT_DIR: &str = "logs";
const AUDIT_FILE: &str = "agent-tools.log";
const AUDIT_ROTATED_FILE: &str = "agent-tools.log.1";
const AUDIT_MAX_BYTES: u64 = 1024 * 1024;

/// Locks a mutex and keeps working after a panic in another holder: the
/// guarded data here is always left consistent between statements.
pub(crate) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub(crate) fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis() as u64)
        .unwrap_or(0)
}

/// The tool name is not in the registry, or its domain is not available.
#[derive(Debug, PartialEq, Eq)]
pub struct UnknownTool;

type RustHandler = fn(&AppHandle, &ToolsState, &Value) -> ToolOutcome;

/// Handlers of the tools with `"executor": "rust"`. A unit test checks that
/// every such tool has one.
fn rust_handler(_name: &str) -> Option<RustHandler> {
    None
}

struct ToolsInner {
    /// Calls waiting for the webview, by call id.
    pending: Mutex<HashMap<String, mpsc::SyncSender<ToolOutcome>>>,
    /// Optional domains the webview reported as bound.
    domains: RwLock<HashSet<String>>,
    in_flight: AtomicUsize,
    audit: Mutex<()>,
    permissions: permissions::PermissionState,
}

/// Shared state of the tool layer. Lives in Tauri state.
#[derive(Clone)]
pub struct ToolsState {
    inner: Arc<ToolsInner>,
}

impl Default for ToolsState {
    fn default() -> Self {
        Self::new()
    }
}

/// Frees one in-flight slot when a call ends, however it ends.
struct InFlight(ToolsState);

impl Drop for InFlight {
    fn drop(&mut self) {
        self.0.inner.in_flight.fetch_sub(1, Ordering::SeqCst);
    }
}

static CALL_COUNTER: AtomicU64 = AtomicU64::new(0);

fn next_call_id() -> String {
    let n = CALL_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("tool_{n}")
}

impl ToolsState {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(ToolsInner {
                pending: Mutex::new(HashMap::new()),
                domains: RwLock::new(HashSet::new()),
                in_flight: AtomicUsize::new(0),
                audit: Mutex::new(()),
                permissions: permissions::PermissionState::new(),
            }),
        }
    }

    pub fn permissions(&self) -> &permissions::PermissionState {
        &self.inner.permissions
    }

    fn domain_available(&self, domain: &str) -> bool {
        if ALWAYS_AVAILABLE_DOMAINS.contains(&domain) {
            return true;
        }
        self.inner
            .domains
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .contains(domain)
    }

    fn is_available(&self, tool: &ToolDef) -> bool {
        if tool.domain == JOBS_DOMAIN {
            return all_tools()
                .iter()
                .any(|other| other.long_running && self.domain_available(&other.domain));
        }
        self.domain_available(&tool.domain)
    }

    /// The tool by name, when it exists and can run in this build.
    pub fn lookup(&self, name: &str) -> Option<&'static ToolDef> {
        all_tools()
            .iter()
            .find(|tool| tool.name == name)
            .filter(|tool| self.is_available(tool))
    }

    /// The `tools` array of an MCP `tools/list` result.
    pub fn mcp_tool_list(&self) -> Value {
        Value::Array(
            all_tools()
                .iter()
                .filter(|tool| self.is_available(tool))
                .map(ToolDef::mcp_entry)
                .collect(),
        )
    }

    /// Replaces the set of optional domains. Unknown names are ignored.
    /// Returns the domains that are available afterwards.
    pub fn set_optional_domains(&self, wanted: &[String]) -> Vec<String> {
        let accepted: HashSet<String> = wanted
            .iter()
            .filter(|domain| OPTIONAL_DOMAINS.contains(&domain.as_str()))
            .cloned()
            .collect();
        {
            let mut domains = self
                .inner
                .domains
                .write()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            *domains = accepted;
        }
        let mut available: Vec<String> = ALWAYS_AVAILABLE_DOMAINS
            .iter()
            .chain(OPTIONAL_DOMAINS.iter())
            .filter(|domain| self.domain_available(domain))
            .map(|domain| domain.to_string())
            .collect();
        available.sort();
        available
    }

    fn acquire_slot(&self) -> Option<InFlight> {
        if self.inner.in_flight.fetch_add(1, Ordering::SeqCst) >= MAX_IN_FLIGHT_CALLS {
            self.inner.in_flight.fetch_sub(1, Ordering::SeqCst);
            return None;
        }
        Some(InFlight(self.clone()))
    }

    /// Hands the webview's answer to the waiting call. False when no call
    /// with this id waits any more (it timed out).
    fn resolve(&self, call_id: &str, outcome: ToolOutcome) -> bool {
        let sender = lock(&self.inner.pending).remove(call_id);
        match sender {
            Some(sender) => sender.send(outcome).is_ok(),
            None => false,
        }
    }

    /// Appends one line to the audit log: time, caller kind, tool, risk and
    /// whether it worked. Arguments and results are never written.
    fn audit(&self, app: &AppHandle, caller: &Caller, tool: &ToolDef, verdict: &str) {
        let Ok(base) = app.path().app_data_dir() else {
            return;
        };
        let dir = base.join(AUDIT_DIR);
        let _guard = lock(&self.inner.audit);
        if std::fs::create_dir_all(&dir).is_err() {
            return;
        }
        let path = dir.join(AUDIT_FILE);
        if let Ok(meta) = std::fs::metadata(&path) {
            if meta.len() > AUDIT_MAX_BYTES {
                let _ = std::fs::rename(&path, dir.join(AUDIT_ROTATED_FILE));
            }
        }
        let line = json!({
            "ts": now_ms(),
            "caller": caller.kind(),
            "tool": tool.name,
            "risk": tool.risk.as_str(),
            "result": verdict,
        });
        if let Ok(mut file) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
        {
            let _ = writeln!(file, "{line}");
        }
    }
}

/// Sends the call to the webview and waits for its answer, at most the
/// tool's `timeoutMs`.
async fn call_webview(
    app: &AppHandle,
    tools: &ToolsState,
    tool: &'static ToolDef,
    caller: &Caller,
    arguments: Value,
) -> ToolOutcome {
    let call_id = next_call_id();
    let (sender, receiver) = mpsc::sync_channel::<ToolOutcome>(1);
    lock(&tools.inner.pending).insert(call_id.clone(), sender);

    let emitted = app.emit(
        TOOL_CALL_EVENT,
        json!({
            "callId": call_id,
            "toolName": tool.name,
            "arguments": arguments,
            "caller": caller.kind(),
        }),
    );
    if emitted.is_err() {
        lock(&tools.inner.pending).remove(&call_id);
        return ToolOutcome::error("Backstage could not hand the call to its window");
    }

    let timeout = tool.timeout();
    let waited =
        tauri::async_runtime::spawn_blocking(move || receiver.recv_timeout(timeout)).await;
    lock(&tools.inner.pending).remove(&call_id);

    match waited {
        Ok(Ok(outcome)) => outcome,
        _ => ToolOutcome::error(format!(
            "{} did not answer within {} seconds. The Backstage window may be busy or closed.",
            tool.name,
            timeout.as_secs()
        )),
    }
}

async fn call_rust(
    app: &AppHandle,
    tools: &ToolsState,
    tool: &'static ToolDef,
    arguments: Value,
) -> ToolOutcome {
    let Some(handler) = rust_handler(&tool.name) else {
        return ToolOutcome::error(format!("{} has no handler in this build", tool.name));
    };
    let app = app.clone();
    let tools = tools.clone();
    let ran =
        tauri::async_runtime::spawn_blocking(move || handler(&app, &tools, &arguments)).await;
    match ran {
        Ok(outcome) => outcome,
        Err(_) => ToolOutcome::error(format!("{} stopped unexpectedly", tool.name)),
    }
}

/// Runs one tool call for an agent. `Err(UnknownTool)` is a protocol error
/// (the name is not offered); every other failure is an `isError` outcome the
/// model can read and act on.
pub async fn dispatch(
    app: &AppHandle,
    caller: &Caller,
    name: &str,
    arguments: Value,
) -> Result<ToolOutcome, UnknownTool> {
    let Some(tools) = app
        .try_state::<ToolsState>()
        .map(|state| state.inner().clone())
    else {
        return Ok(ToolOutcome::error("Backstage tools are not ready yet"));
    };
    let Some(tool) = tools.lookup(name) else {
        return Err(UnknownTool);
    };
    if let Err(message) = validate::validate(&tool.input_schema, &arguments) {
        tools.audit(app, caller, tool, "invalid");
        return Ok(ToolOutcome::error(format!(
            "Invalid arguments for {name}. {message}"
        )));
    }
    // The wait for the user's answer does not count toward the tool's
    // timeout and holds no call slot.
    if let Err(refusal) = permissions::check(app, &tools, caller, tool, &arguments).await {
        tools.audit(app, caller, tool, "refused");
        return Ok(ToolOutcome::error(refusal));
    }
    let Some(_slot) = tools.acquire_slot() else {
        return Ok(ToolOutcome::error(
            "Too many tool calls are running. Wait for one to finish and retry.",
        ));
    };

    let outcome = match tool.executor {
        Executor::Webview => call_webview(app, &tools, tool, caller, arguments).await,
        Executor::Rust => call_rust(app, &tools, tool, arguments).await,
    };
    tools.audit(app, caller, tool, if outcome.is_error { "error" } else { "ok" });
    Ok(outcome)
}

/// The webview's answer to an `agent-tool-call` event.
#[tauri::command]
pub fn agent_tool_result(
    state: State<'_, ToolsState>,
    call_id: String,
    outcome: Value,
) -> Result<(), String> {
    if state.resolve(&call_id, ToolOutcome::from_webview(&outcome)) {
        Ok(())
    } else {
        Err(format!("No pending tool call: {call_id}"))
    }
}

/// The webview reports which optional tool domains it can serve.
#[tauri::command]
pub fn agent_tools_set_domains(state: State<'_, ToolsState>, domains: Vec<String>) -> Vec<String> {
    state.set_optional_domains(&domains)
}

/// The tools an agent sees right now, with their risk, for the settings page.
#[tauri::command]
pub fn agent_tools_list(state: State<'_, ToolsState>) -> Value {
    Value::Array(
        all_tools()
            .iter()
            .filter(|tool| state.is_available(tool))
            .map(|tool| {
                json!({
                    "name": tool.name,
                    "title": tool.title,
                    "domain": tool.domain,
                    "risk": tool.risk.as_str(),
                    "capture": tool.confirm == Confirm::Capture,
                    "longRunning": tool.long_running,
                })
            })
            .collect(),
    )
}

#[cfg(test)]
#[path = "mod_tests.rs"]
mod tests;
