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
pub mod permissions;
pub mod validate;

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
    include_str!("../../tools/jobs.json"),
];

/// Highest manifest `schemaVersion` this build reads.
pub const MANIFEST_SCHEMA_VERSION: u32 = 1;

/// Domains whose tools always work. The others (`recording`, `video`) are
/// switched on by the webview once their code is part of the build and bound
/// (`agent_tools_set_domains`).
const ALWAYS_AVAILABLE_DOMAINS: &[&str] = &["image"];
const OPTIONAL_DOMAINS: &[&str] = &["recording", "video"];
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

/// Who is calling a tool. Decided by which token the request carried.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Caller {
    /// Holder of the per-install token (Claude Code, an SDK script, Ryu).
    External,
    /// An agent process that the in-app chat started and handed a
    /// short-lived token for one session.
    InApp { label: String },
}

impl Caller {
    /// Stable name for policies, prompts and the audit log.
    pub fn kind(&self) -> &'static str {
        match self {
            Caller::External => "external",
            Caller::InApp { .. } => "in-app",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Executor {
    /// The handler lives in the webview (`src/lib/agent-tools`).
    Webview,
    /// The handler lives in Rust (`rust_handler`).
    Rust,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Risk {
    Read,
    Write,
    Destructive,
}

impl Risk {
    pub fn as_str(self) -> &'static str {
        match self {
            Risk::Read => "read",
            Risk::Write => "write",
            Risk::Destructive => "destructive",
        }
    }
}

/// What decides whether the user is asked before a tool runs.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Confirm {
    /// The policy for the tool's `risk`.
    #[default]
    Risk,
    /// The tool starts a capture of the screen, a window, the camera or the
    /// microphone. Its own, stricter policy class (`permissions`).
    Capture,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolDef {
    pub name: String,
    pub title: String,
    pub description: String,
    /// Filled from the manifest file's `domain`.
    #[serde(default)]
    pub domain: String,
    pub executor: Executor,
    pub risk: Risk,
    #[serde(default)]
    pub confirm: Confirm,
    pub timeout_ms: u64,
    #[serde(default)]
    pub long_running: bool,
    pub input_schema: Value,
}

impl ToolDef {
    /// The entry of this tool in an MCP `tools/list` result.
    pub fn mcp_entry(&self) -> Value {
        json!({
            "name": self.name,
            "title": self.title,
            "description": self.description,
            "inputSchema": self.input_schema,
            "annotations": {
                "title": self.title,
                "readOnlyHint": self.risk == Risk::Read,
                "destructiveHint": self.risk == Risk::Destructive,
                "idempotentHint": false,
                "openWorldHint": false
            }
        })
    }

    pub fn timeout(&self) -> Duration {
        Duration::from_millis(self.timeout_ms.clamp(MIN_TIMEOUT_MS, MAX_TIMEOUT_MS))
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ManifestFile {
    schema_version: u32,
    domain: String,
    tools: Vec<ToolDef>,
}

fn is_valid_tool_name(name: &str) -> bool {
    name.starts_with("backstage_")
        && name.len() <= 64
        && name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

fn parse_manifest(source: &str) -> Result<Vec<ToolDef>, String> {
    let file: ManifestFile = serde_json::from_str(source).map_err(|e| e.to_string())?;
    let ManifestFile {
        schema_version,
        domain,
        tools,
    } = file;
    if schema_version == 0 || schema_version > MANIFEST_SCHEMA_VERSION {
        return Err(format!(
            "manifest \"{domain}\" has schemaVersion {schema_version}, this build reads up to {MANIFEST_SCHEMA_VERSION}"
        ));
    }
    let mut out = Vec::with_capacity(tools.len());
    for mut tool in tools {
        if !is_valid_tool_name(&tool.name) {
            return Err(format!("manifest \"{domain}\": bad tool name \"{}\"", tool.name));
        }
        if !tool.input_schema.is_object() {
            return Err(format!(
                "manifest \"{domain}\": inputSchema of \"{}\" is not an object",
                tool.name
            ));
        }
        tool.domain = domain.clone();
        out.push(tool);
    }
    Ok(out)
}

/// Every declared tool, whether or not its domain is available right now.
/// A manifest that does not parse is left out as a whole: its tools vanish
/// instead of running with a schema nobody checked.
pub fn all_tools() -> &'static [ToolDef] {
    static REGISTRY: OnceLock<Vec<ToolDef>> = OnceLock::new();
    REGISTRY.get_or_init(|| {
        let mut all: Vec<ToolDef> = Vec::new();
        let mut seen: HashSet<String> = HashSet::new();
        for source in MANIFESTS {
            match parse_manifest(source) {
                Ok(tools) => {
                    for tool in tools {
                        if seen.insert(tool.name.clone()) {
                            all.push(tool);
                        } else {
                            eprintln!("[tools] duplicate tool name left out: {}", tool.name);
                        }
                    }
                }
                Err(err) => eprintln!("[tools] manifest left out: {err}"),
            }
        }
        all
    })
}

/// What a tool call produced: MCP content blocks, an optional structured
/// object, and whether the tool failed.
#[derive(Clone, Debug, PartialEq)]
pub struct ToolOutcome {
    /// `{ "type": "text", "text" }` and `{ "type": "image", "data", "mimeType" }`.
    pub content: Vec<Value>,
    pub structured: Option<Value>,
    pub is_error: bool,
}

impl ToolOutcome {
    pub fn error(message: impl Into<String>) -> Self {
        Self {
            content: vec![json!({ "type": "text", "text": message.into() })],
            structured: None,
            is_error: true,
        }
    }

    /// A successful result that is one JSON object: sent as
    /// `structuredContent`, and as a text block for clients that read only text.
    pub fn object(value: Value) -> Self {
        let text = value.to_string();
        Self {
            content: vec![json!({ "type": "text", "text": text })],
            structured: if value.is_object() { Some(value) } else { None },
            is_error: false,
        }
    }

    /// The `result` of an MCP `tools/call` response.
    pub fn to_mcp(&self) -> Value {
        let mut result = json!({ "content": self.content, "isError": self.is_error });
        if let (Some(structured), Some(map)) = (&self.structured, result.as_object_mut()) {
            map.insert("structuredContent".to_string(), structured.clone());
        }
        result
    }

    /// Reads the outcome the webview handed to `agent_tool_result`. Anything
    /// that is not a well-formed, bounded outcome becomes an error: the
    /// webview is ours, but what reaches an agent is checked all the same.
    pub fn from_webview(raw: &Value) -> Self {
        let unreadable = || Self::error("The tool returned a result Backstage could not read");
        let Some(object) = raw.as_object() else {
            return unreadable();
        };
        let Some(blocks) = object.get("content").and_then(|c| c.as_array()) else {
            return unreadable();
        };
        if blocks.len() > MAX_CONTENT_BLOCKS {
            return Self::error("The tool returned too many content blocks");
        }
        let mut content = Vec::with_capacity(blocks.len());
        let mut total = 0usize;
        for block in blocks {
            match block.get("type").and_then(|t| t.as_str()) {
                Some("text") => {
                    let Some(text) = block.get("text").and_then(|t| t.as_str()) else {
                        return unreadable();
                    };
                    if text.len() > MAX_TEXT_BYTES {
                        return Self::error("The tool returned too much text");
                    }
                    total += text.len();
                    content.push(json!({ "type": "text", "text": text }));
                }
                Some("image") => {
                    let data = block.get("data").and_then(|d| d.as_str()).unwrap_or("");
                    let mime = block.get("mimeType").and_then(|m| m.as_str()).unwrap_or("");
                    if data.is_empty() || !is_base64(data) || !ALLOWED_IMAGE_TYPES.contains(&mime) {
                        return unreadable();
                    }
                    if data.len() > MAX_IMAGE_BASE64_BYTES {
                        return Self::error("The tool returned an image that is too large");
                    }
                    total += data.len();
                    content.push(json!({ "type": "image", "data": data, "mimeType": mime }));
                }
                _ => return unreadable(),
            }
        }
        if total > MAX_RESULT_BYTES {
            return Self::error("The tool returned a result that is too large");
        }
        let structured = object
            .get("structuredContent")
            .filter(|value| value.is_object())
            .cloned();
        let is_error = object
            .get("isError")
            .and_then(|flag| flag.as_bool())
            .unwrap_or(false);
        Self {
            content,
            structured,
            is_error,
        }
    }
}

fn is_base64(data: &str) -> bool {
    data.bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/' || b == b'=')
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
mod tests {
    use super::*;

    #[test]
    fn every_manifest_parses() {
        for source in MANIFESTS {
            parse_manifest(source).expect("manifest must parse");
        }
        assert!(all_tools().iter().any(|tool| tool.name == "backstage_get_editor_state"));
    }

    #[test]
    fn tool_names_are_unique_and_well_formed() {
        let mut seen = HashSet::new();
        for source in MANIFESTS {
            for tool in parse_manifest(source).expect("manifest must parse") {
                assert!(is_valid_tool_name(&tool.name), "bad name {}", tool.name);
                assert!(seen.insert(tool.name.clone()), "duplicate {}", tool.name);
            }
        }
    }

    #[test]
    fn every_schema_is_a_closed_object_that_accepts_its_own_shape() {
        for tool in all_tools() {
            let schema = &tool.input_schema;
            assert_eq!(schema["type"], "object", "{}", tool.name);
            assert_eq!(schema["additionalProperties"], false, "{}", tool.name);
            let required = schema["required"].as_array().cloned().unwrap_or_default();
            if required.is_empty() {
                assert_eq!(validate::validate(schema, &json!({})), Ok(()), "{}", tool.name);
            } else {
                assert!(validate::validate(schema, &json!({})).is_err(), "{}", tool.name);
            }
            assert!(
                validate::validate(schema, &json!({ "__not_a_property__": 1 })).is_err(),
                "{}",
                tool.name
            );
        }
    }

    #[test]
    fn every_rust_tool_has_a_handler() {
        for tool in all_tools() {
            if tool.executor == Executor::Rust {
                assert!(rust_handler(&tool.name).is_some(), "{}", tool.name);
            }
        }
    }

    #[test]
    fn capture_tools_are_never_read_only() {
        for tool in all_tools() {
            if tool.confirm == Confirm::Capture {
                assert_ne!(tool.risk, Risk::Read, "{}", tool.name);
            }
        }
    }

    #[test]
    fn optional_domains_are_off_until_the_webview_binds_them() {
        let tools = ToolsState::new();
        assert!(tools.lookup("backstage_get_editor_state").is_some());
        for tool in all_tools() {
            if OPTIONAL_DOMAINS.contains(&tool.domain.as_str()) {
                assert!(tools.lookup(&tool.name).is_none(), "{}", tool.name);
            }
        }
        let available = tools.set_optional_domains(&[
            "video".to_string(),
            "not-a-domain".to_string(),
        ]);
        assert_eq!(available, vec!["image".to_string(), "video".to_string()]);
        tools.set_optional_domains(&[]);
        assert!(!tools.domain_available("video"));
    }

    #[test]
    fn unknown_tools_are_not_found() {
        let tools = ToolsState::new();
        assert!(tools.lookup("backstage_nope").is_none());
        assert!(tools.lookup("").is_none());
    }

    #[test]
    fn webview_outcomes_are_checked() {
        let good = ToolOutcome::from_webview(&json!({
            "content": [
                { "type": "text", "text": "ok" },
                { "type": "image", "data": "aGVsbG8=", "mimeType": "image/png" }
            ],
            "structuredContent": { "success": true },
            "isError": false
        }));
        assert!(!good.is_error);
        assert_eq!(good.content.len(), 2);
        assert_eq!(good.to_mcp()["structuredContent"]["success"], true);

        let not_an_object = ToolOutcome::from_webview(&json!("text"));
        assert!(not_an_object.is_error);
        let bad_mime = ToolOutcome::from_webview(&json!({
            "content": [{ "type": "image", "data": "aGVsbG8=", "mimeType": "image/svg+xml" }]
        }));
        assert!(bad_mime.is_error);
        let bad_data = ToolOutcome::from_webview(&json!({
            "content": [{ "type": "image", "data": "not base64!", "mimeType": "image/png" }]
        }));
        assert!(bad_data.is_error);
        let unknown_block = ToolOutcome::from_webview(&json!({
            "content": [{ "type": "resource", "uri": "file:///etc/passwd" }]
        }));
        assert!(unknown_block.is_error);
        let structured_not_object = ToolOutcome::from_webview(&json!({
            "content": [], "structuredContent": [1, 2]
        }));
        assert_eq!(structured_not_object.structured, None);
        assert!(structured_not_object.to_mcp().get("structuredContent").is_none());
    }

    #[test]
    fn a_failed_tool_says_so() {
        let failed = ToolOutcome::from_webview(&json!({
            "content": [{ "type": "text", "text": "Layer not found" }],
            "isError": true
        }));
        assert_eq!(failed.to_mcp()["isError"], true);
        assert_eq!(ToolOutcome::error("x").to_mcp()["isError"], true);
        assert_eq!(ToolOutcome::object(json!({ "a": 1 })).to_mcp()["isError"], false);
    }

    #[test]
    fn slots_are_bounded_and_returned() {
        let tools = ToolsState::new();
        let mut held = Vec::new();
        for _ in 0..MAX_IN_FLIGHT_CALLS {
            held.push(tools.acquire_slot().expect("slot"));
        }
        assert!(tools.acquire_slot().is_none());
        held.pop();
        assert!(tools.acquire_slot().is_some());
    }
}
