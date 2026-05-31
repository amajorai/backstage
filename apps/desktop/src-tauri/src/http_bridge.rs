use std::collections::HashMap;
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::{extract::State, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::acp::{tool_definitions, ToolResultSender};

#[derive(Clone)]
pub struct HttpBridgeState {
    pub pending: Arc<Mutex<HashMap<String, ToolResultSender>>>,
    pub app: AppHandle,
}

#[derive(Deserialize)]
pub struct ToolCallRequest {
    pub name: String,
    pub arguments: serde_json::Value,
}

#[derive(Serialize)]
pub struct ContentBlock {
    #[serde(rename = "type")]
    pub block_type: String,
    pub text: String,
}

#[derive(Serialize)]
pub struct ToolCallResponse {
    pub content: Vec<ContentBlock>,
    #[serde(rename = "isError")]
    pub is_error: bool,
}

fn generate_call_id() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .subsec_nanos();
    format!("http_{nanos}")
}

async fn handle_list_tools() -> Json<serde_json::Value> {
    Json(serde_json::json!({ "tools": tool_definitions() }))
}

async fn handle_tool_call(
    State(state): State<HttpBridgeState>,
    Json(body): Json<ToolCallRequest>,
) -> Json<ToolCallResponse> {
    let call_id = generate_call_id();
    let (sender, receiver) = mpsc::sync_channel::<Result<serde_json::Value, String>>(1);

    {
        state.pending.lock().unwrap().insert(call_id.clone(), sender);
    }

    let _ = state.app.emit(
        "acp-tool-call",
        serde_json::json!({
            "callId": call_id,
            "toolName": body.name,
            "arguments": body.arguments,
        }),
    );

    let call_id_clone = call_id.clone();
    let pending_clone = state.pending.clone();

    let join_result = tokio::task::spawn_blocking(move || {
        receiver.recv_timeout(Duration::from_secs(30))
    })
    .await;

    pending_clone.lock().unwrap().remove(&call_id_clone);

    match join_result {
        Ok(Ok(Ok(value))) => {
            let text = match &value {
                serde_json::Value::String(s) => s.clone(),
                other => other.to_string(),
            };
            Json(ToolCallResponse {
                content: vec![ContentBlock { block_type: "text".into(), text }],
                is_error: false,
            })
        }
        Ok(Ok(Err(err))) => Json(ToolCallResponse {
            content: vec![ContentBlock { block_type: "text".into(), text: err }],
            is_error: true,
        }),
        _ => Json(ToolCallResponse {
            content: vec![ContentBlock {
                block_type: "text".into(),
                text: "Tool call timed out after 30s".into(),
            }],
            is_error: true,
        }),
    }
}

pub async fn start(
    pending: Arc<Mutex<HashMap<String, ToolResultSender>>>,
    app: AppHandle,
    port: u16,
) {
    let state = HttpBridgeState { pending, app };
    let router = Router::new()
        .route("/api/tools", get(handle_list_tools))
        .route("/api/tools/call", post(handle_tool_call))
        .with_state(state);

    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    let listener = match tokio::net::TcpListener::bind(addr).await {
        Ok(l) => l,
        Err(_) => return,
    };

    let _ = axum::serve(listener, router).await;
}
