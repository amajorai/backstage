//! `POST /mcp`: the JSON-RPC messages of MCP (`initialize`, `ping`,
//! `tools/list`, `tools/call`), one at a time or as a batch.

use axum::body::Bytes;
use axum::extract::State;
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::Response;
use axum::Extension;
use serde_json::{json, Value};
use tauri::Manager;

use crate::tools::{self, ToolsState};

use super::reply::{accepted, json_response, reject};
use super::{Caller, Shared};

const MAX_BATCH_MESSAGES: usize = 32;

/// Newest first. The bridge answers plain JSON to every POST and has no
/// server-to-client stream, which all three revisions allow.
const SUPPORTED_PROTOCOL_VERSIONS: &[&str] = &["2025-06-18", "2025-03-26", "2024-11-05"];

pub(super) fn is_json_content_type(headers: &HeaderMap) -> bool {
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

pub(super) fn negotiate_protocol_version(requested: Option<&str>) -> &'static str {
    requested
        .and_then(|wanted| {
            SUPPORTED_PROTOCOL_VERSIONS
                .iter()
                .find(|supported| **supported == wanted)
                .copied()
        })
        .unwrap_or(SUPPORTED_PROTOCOL_VERSIONS[0])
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
pub(super) async fn handle_mcp(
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
