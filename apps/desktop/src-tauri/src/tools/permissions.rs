//! Who may run which tool without asking the user.
//!
//! Every tool call has a class: its `risk` (read, write, destructive), or
//! `capture` when the tool starts a recording of the screen, a window, the
//! camera or the microphone, or `share` when it hands the agent pictures of
//! the user's own videos. The policy maps (caller kind, class) to allow,
//! ask or deny. It is kept in `settings.json` under `agent_tool_policy`.
//!
//! Defaults: an external caller (holder of the bridge token) is asked for
//! destructive tools; the in-app chat is not. A capture ALWAYS asks, for
//! every caller, whatever the settings file says: "allow" is read as "ask",
//! and "always allow" is not offered for it. So no agent can start a
//! recording without a click in the Backstage window. A share asks every
//! caller too, as the pictures go on to the AI provider of the agent, but the
//! user may allow it for good.
//!
//! "Ask" shows a prompt in the main window (event `agent-permission-request`)
//! and waits for `agent_permission_respond`. No answer within
//! `ASK_TIMEOUT_SECS` is a refusal.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Map, Value};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_store::StoreExt;

use super::{lock, Caller, Confirm, Risk, ToolDef, ToolsState};

mod policy;

pub use policy::*;

pub const PERMISSION_EVENT: &str = "agent-permission-request";
pub const PERMISSION_RESOLVED_EVENT: &str = "agent-permission-resolved";

const SETTINGS_STORE: &str = "settings.json";
const POLICY_FIELD: &str = "agent_tool_policy";
pub const POLICY_SCHEMA_VERSION: u64 = 1;

const ASK_TIMEOUT_SECS: u64 = 120;
const MAX_PENDING_PROMPTS: usize = 8;
/// After a refusal the same tool from the same kind of caller is refused
/// without a new prompt for this long, so an agent cannot wear the user down.
const DENY_COOLDOWN_SECS: u64 = 15;
const MAX_SUMMARY_CHARS: usize = 900;
const MAX_SUMMARY_STRING_CHARS: usize = 120;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Allow,
    Ask,
    Deny,
}

impl Mode {
    fn parse(text: &str) -> Option<Self> {
        match text {
            "allow" => Some(Mode::Allow),
            "ask" => Some(Mode::Ask),
            "deny" => Some(Mode::Deny),
            _ => None,
        }
    }

    fn as_str(self) -> &'static str {
        match self {
            Mode::Allow => "allow",
            Mode::Ask => "ask",
            Mode::Deny => "deny",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Class {
    Read,
    Write,
    Destructive,
    Capture,
    Share,
}

impl Class {
    pub fn of(tool: &ToolDef) -> Self {
        match tool.confirm {
            Confirm::Capture => return Class::Capture,
            Confirm::Share => return Class::Share,
            Confirm::Risk => {}
        }
        match tool.risk {
            Risk::Read => Class::Read,
            Risk::Write => Class::Write,
            Risk::Destructive => Class::Destructive,
        }
    }

    fn key(self) -> &'static str {
        match self {
            Class::Read => "read",
            Class::Write => "write",
            Class::Destructive => "destructive",
            Class::Capture => "capture",
            Class::Share => "share",
        }
    }
}

fn stored_policy(app: &AppHandle) -> Option<Value> {
    app.store(SETTINGS_STORE)
        .ok()
        .and_then(|store| store.get(POLICY_FIELD))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Answer {
    AllowOnce,
    AllowAlways,
    Deny,
}

/// One prompt the user has not answered yet.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PermissionRequest {
    pub request_id: String,
    /// "external" or "in-app".
    pub caller: String,
    pub tool: String,
    pub title: String,
    /// "read", "write" or "destructive".
    pub risk: String,
    /// True when the tool starts a capture.
    pub capture: bool,
    /// True when the tool hands the agent pictures of the user's videos.
    pub share: bool,
    /// The arguments, shortened, for the user to read.
    pub summary: String,
    /// Whether "always allow for this run" may be offered.
    pub allow_always: bool,
    pub expires_in_secs: u64,
}

struct PendingAsk {
    sender: mpsc::SyncSender<Answer>,
    request: PermissionRequest,
}

pub struct PermissionState {
    pending: Mutex<HashMap<String, PendingAsk>>,
    /// (caller kind, tool) pairs the user allowed for the rest of this run.
    granted: Mutex<HashSet<(String, String)>>,
    /// (caller kind, tool) pairs refused a moment ago.
    cooling: Mutex<HashMap<(String, String), Instant>>,
    counter: AtomicU64,
}

impl Default for PermissionState {
    fn default() -> Self {
        Self::new()
    }
}

impl PermissionState {
    pub fn new() -> Self {
        Self {
            pending: Mutex::new(HashMap::new()),
            granted: Mutex::new(HashSet::new()),
            cooling: Mutex::new(HashMap::new()),
            counter: AtomicU64::new(0),
        }
    }

    fn is_granted(&self, key: &(String, String)) -> bool {
        lock(&self.granted).contains(key)
    }

    fn is_cooling(&self, key: &(String, String)) -> bool {
        let mut cooling = lock(&self.cooling);
        let expired = match cooling.get(key) {
            Some(until) => *until <= Instant::now(),
            None => return false,
        };
        if expired {
            cooling.remove(key);
        }
        !expired
    }

    fn start_cooldown(&self, key: (String, String)) {
        lock(&self.cooling).insert(key, Instant::now() + Duration::from_secs(DENY_COOLDOWN_SECS));
    }

    /// Registers a prompt. `None` when too many are waiting already.
    fn open(
        &self,
        caller: &Caller,
        tool: &ToolDef,
        class: Class,
        arguments: &Value,
    ) -> Option<(PermissionRequest, mpsc::Receiver<Answer>)> {
        let mut pending = lock(&self.pending);
        if pending.len() >= MAX_PENDING_PROMPTS {
            return None;
        }
        let n = self.counter.fetch_add(1, Ordering::Relaxed);
        let request = PermissionRequest {
            request_id: format!("perm_{n}"),
            caller: caller.kind().to_string(),
            tool: tool.name.clone(),
            title: tool.title.clone(),
            risk: tool.risk.as_str().to_string(),
            capture: class == Class::Capture,
            share: class == Class::Share,
            summary: summarize_arguments(arguments),
            allow_always: class != Class::Capture,
            expires_in_secs: ASK_TIMEOUT_SECS,
        };
        let (sender, receiver) = mpsc::sync_channel::<Answer>(1);
        pending.insert(
            request.request_id.clone(),
            PendingAsk {
                sender,
                request: request.clone(),
            },
        );
        Some((request, receiver))
    }

    fn close(&self, request_id: &str) -> Option<PendingAsk> {
        lock(&self.pending).remove(request_id)
    }

    fn pending_requests(&self) -> Vec<PermissionRequest> {
        let mut requests: Vec<PermissionRequest> = lock(&self.pending)
            .values()
            .map(|ask| ask.request.clone())
            .collect();
        requests.sort_by(|a, b| a.request_id.cmp(&b.request_id));
        requests
    }

    /// Forgets every "always allow" of this run (the bridge was turned off,
    /// or the token was replaced).
    pub fn forget_grants(&self) {
        lock(&self.granted).clear();
    }
}

fn shorten(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text.to_string();
    }
    let kept: String = text.chars().take(max_chars).collect();
    format!("{kept}... ({} characters)", text.chars().count())
}

fn shorten_strings(value: &Value, depth: usize) -> Value {
    if depth > 6 {
        return json!("...");
    }
    match value {
        Value::String(text) => Value::String(shorten(text, MAX_SUMMARY_STRING_CHARS)),
        Value::Array(items) => Value::Array(
            items
                .iter()
                .take(20)
                .map(|item| shorten_strings(item, depth + 1))
                .collect(),
        ),
        Value::Object(map) => Value::Object(
            map.iter()
                .map(|(key, child)| (key.clone(), shorten_strings(child, depth + 1)))
                .collect(),
        ),
        other => other.clone(),
    }
}

/// The arguments as short, readable JSON for the prompt. Long strings (image
/// data, long texts) are cut.
pub fn summarize_arguments(arguments: &Value) -> String {
    let compact = shorten_strings(arguments, 0);
    let pretty = serde_json::to_string_pretty(&compact).unwrap_or_default();
    shorten(&pretty, MAX_SUMMARY_CHARS)
}

/// Whether the call may run. `Err` carries the sentence the agent is told.
pub async fn check(
    app: &AppHandle,
    tools: &ToolsState,
    caller: &Caller,
    tool: &'static ToolDef,
    arguments: &Value,
) -> Result<(), String> {
    let class = Class::of(tool);
    let mode = mode_from_policy(stored_policy(app).as_ref(), caller.kind(), class);
    let state = tools.permissions();
    let key = (caller.kind().to_string(), tool.name.clone());
    match mode {
        Mode::Allow => return Ok(()),
        Mode::Deny => {
            return Err(format!(
                "{} is turned off for this kind of agent in Backstage's settings.",
                tool.name
            ));
        }
        Mode::Ask => {}
    }
    if class != Class::Capture && state.is_granted(&key) {
        return Ok(());
    }
    if state.is_cooling(&key) {
        return Err(format!(
            "The user just refused {}. Do not retry it right away.",
            tool.name
        ));
    }
    let Some((request, receiver)) = state.open(caller, tool, class, arguments) else {
        return Err(
            "Too many permission prompts are waiting in Backstage. Wait for the user.".to_string(),
        );
    };
    let request_id = request.request_id.clone();
    if app.emit(PERMISSION_EVENT, request).is_err() {
        state.close(&request_id);
        return Err("Backstage could not show the permission prompt.".to_string());
    }

    let waited = tauri::async_runtime::spawn_blocking(move || {
        receiver.recv_timeout(Duration::from_secs(ASK_TIMEOUT_SECS))
    })
    .await;
    state.close(&request_id);
    let _ = app.emit(PERMISSION_RESOLVED_EVENT, json!({ "requestId": request_id }));

    match waited {
        Ok(Ok(Answer::AllowOnce)) => Ok(()),
        Ok(Ok(Answer::AllowAlways)) => {
            if class != Class::Capture {
                lock(&state.granted).insert(key);
            }
            Ok(())
        }
        Ok(Ok(Answer::Deny)) => {
            state.start_cooldown(key);
            Err(format!("The user refused {} in Backstage.", tool.name))
        }
        _ => Err(format!(
            "Nobody answered the permission prompt for {} in Backstage within {ASK_TIMEOUT_SECS} seconds.",
            tool.name
        )),
    }
}

/// The user's answer to a prompt.
#[tauri::command]
pub fn agent_permission_respond(
    state: State<'_, ToolsState>,
    request_id: String,
    decision: String,
) -> Result<(), String> {
    let answer = match decision.as_str() {
        "allow_once" => Answer::AllowOnce,
        "allow_always" => Answer::AllowAlways,
        "deny" => Answer::Deny,
        _ => return Err("decision must be allow_once, allow_always or deny".to_string()),
    };
    let Some(ask) = state.permissions().close(&request_id) else {
        return Err("This prompt is no longer waiting".to_string());
    };
    // "Always" is never honoured for a capture, whatever the window sent.
    let answer = if answer == Answer::AllowAlways && !ask.request.allow_always {
        Answer::AllowOnce
    } else {
        answer
    };
    ask.sender
        .send(answer)
        .map_err(|_| "This prompt is no longer waiting".to_string())
}

/// Prompts that still wait, for a window that was just (re)loaded.
#[tauri::command]
pub fn agent_permission_pending(state: State<'_, ToolsState>) -> Vec<PermissionRequest> {
    state.permissions().pending_requests()
}

#[tauri::command]
pub fn agent_policy_get(app: AppHandle) -> Value {
    effective_policy(stored_policy(&app).as_ref())
}

#[tauri::command]
pub fn agent_policy_set(
    app: AppHandle,
    state: State<'_, ToolsState>,
    policy: Value,
) -> Result<Value, String> {
    let store = app
        .store(SETTINGS_STORE)
        .map_err(|e| format!("Could not open the settings: {e}"))?;
    let merged = merge_policy(store.get(POLICY_FIELD).as_ref(), &policy)?;
    store.set(POLICY_FIELD, merged.clone());
    store
        .save()
        .map_err(|e| format!("Could not save the settings: {e}"))?;
    // A stricter policy must not be bypassed by an earlier "always allow".
    state.permissions().forget_grants();
    Ok(effective_policy(Some(&merged)))
}

#[cfg(test)]
#[path = "permissions_tests.rs"]
mod tests;
