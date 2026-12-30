//! The messages of one agent session: sending them, reading the answers.

use super::*;

pub(super) fn collect_agent_message_chunk(msg: &serde_json::Value, collected_text: &mut String) {
    let params = match msg.get("params") {
        Some(params) => params,
        None => return,
    };
    let update = params.get("update").unwrap_or(params);
    let update_kind = update
        .get("sessionUpdate")
        .or_else(|| update.get("kind"))
        .and_then(|k| k.as_str());
    if update_kind != Some("agent_message_chunk") {
        return;
    }
    let Some(content) = update.get("content") else {
        return;
    };
    if content.get("type").and_then(|t| t.as_str()) != Some("text") {
        return;
    }
    if let Some(text) = content.get("text").and_then(|t| t.as_str()) {
        collected_text.push_str(text);
    }
}

pub(super) fn reject_permission_option_id(msg: &serde_json::Value) -> String {
    msg["params"]["options"]
        .as_array()
        .and_then(|options| {
            options.iter().find_map(|option| {
                let kind = option.get("kind").and_then(|k| k.as_str());
                let option_id = option.get("optionId").and_then(|id| id.as_str());
                if kind == Some("reject_once") || option_id == Some("reject-once") {
                    option_id.map(str::to_string)
                } else {
                    None
                }
            })
        })
        .unwrap_or_else(|| "reject-once".to_string())
}

pub(super) fn send_msg(writer_tx: &mpsc::Sender<String>, msg: serde_json::Value) -> Result<(), String> {
    writer_tx
        .send(msg.to_string())
        .map_err(|_| "Failed to send message to agent (channel closed)".to_string())
}

pub(super) fn wait_for_response(
    reader_rx: &mpsc::Receiver<serde_json::Value>,
    writer_tx: &mpsc::Sender<String>,
    id: u64,
    timeout_secs: u64,
) -> Result<serde_json::Value, String> {
    let msg = wait_for_response_allow_error(reader_rx, writer_tx, id, timeout_secs)?;
    if let Some(err) = msg.get("error") {
        return Err(format!("ACP error response: {err}"));
    }
    Ok(msg)
}

pub(super) fn wait_for_response_allow_error(
    reader_rx: &mpsc::Receiver<serde_json::Value>,
    writer_tx: &mpsc::Sender<String>,
    id: u64,
    timeout_secs: u64,
) -> Result<serde_json::Value, String> {
    let deadline = Instant::now() + Duration::from_secs(timeout_secs);
    let id_val = serde_json::json!(id);

    loop {
        let now = Instant::now();
        if now >= deadline {
            return Err(format!(
                "Timeout after {timeout_secs}s waiting for ACP response to request {id}"
            ));
        }
        let remaining = deadline - now;
        let msg = reader_rx
            .recv_timeout(remaining)
            .map_err(|_| format!("Timeout waiting for ACP response to request {id}"))?;

        if msg.get("method").and_then(|m| m.as_str()) == Some("session/request_permission") {
            if let Some(req_id) = msg.get("id").cloned() {
                let option_id = reject_permission_option_id(&msg);
                let _ = send_msg(
                    writer_tx,
                    serde_json::json!({
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "result": { "optionId": option_id }
                    }),
                );
            }
            continue;
        }

        if msg.get("method").and_then(|m| m.as_str()) == Some("requestPermission") {
            if let Some(req_id) = msg.get("id").cloned() {
                let _ = send_msg(
                    writer_tx,
                    serde_json::json!({
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "result": { "selectedOption": "reject_once" }
                    }),
                );
            }
            continue;
        }

        if msg.get("id") == Some(&id_val) {
            return Ok(msg);
        }
    }
}
