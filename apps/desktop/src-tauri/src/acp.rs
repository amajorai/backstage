use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

use crate::http_bridge::BridgeManager;

#[tauri::command]
pub async fn acp_prompt(
    app: AppHandle,
    agent_command: String,
    agent_args: Vec<String>,
    env_vars: HashMap<String, String>,
    prompt_text: String,
    image_data: Option<String>,
    image_mime_type: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        run_acp_prompt(
            app,
            agent_command,
            agent_args,
            env_vars,
            prompt_text,
            image_data,
            image_mime_type,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

fn run_acp_prompt(
    app: AppHandle,
    agent_command: String,
    agent_args: Vec<String>,
    env_vars: HashMap<String, String>,
    prompt_text: String,
    image_data: Option<String>,
    image_mime_type: Option<String>,
) -> Result<String, String> {
    // On Windows, npm/bun-installed CLIs (npx, bunx, gemini, codex, …) are
    // `.cmd`/`.bat` shims, not `.exe`. Rust's spawn only resolves `.exe` by
    // PATH, so resolve the shim to a concrete path first or it fails to launch.
    let resolved_command = resolve_agent_command(&agent_command);
    let mut command = Command::new(&resolved_command);
    command
        .args(&agent_args)
        .envs(&env_vars)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    // On Windows, spawning a `.cmd`/`.bat` shim runs it through cmd.exe, which
    // flashes a console window because the Tauri app has no console of its own.
    // CREATE_NO_WINDOW hides it without affecting the piped stdin/stdout/stderr.
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = command
        .spawn()
        .map_err(|e| format!("Failed to spawn agent '{}': {}", agent_command, e))?;

    let stdin = child.stdin.take().ok_or("Failed to get agent stdin")?;
    let stdout = child.stdout.take().ok_or("Failed to get agent stdout")?;
    let stderr = child.stderr.take();

    // Drain stderr into a capped buffer so a failed handshake can report what
    // the agent actually printed (e.g. "unknown option '--acp'").
    let stderr_buf = Arc::new(Mutex::new(String::new()));
    let stderr_thread = stderr.map(|stderr| {
        let buf = stderr_buf.clone();
        thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines() {
                match line {
                    Ok(l) => {
                        if let Ok(mut s) = buf.lock() {
                            if s.len() < 8192 {
                                s.push_str(&l);
                                s.push('\n');
                            }
                        }
                    }
                    Err(_) => break,
                }
            }
        })
    });

    let (reader_tx, reader_rx) = mpsc::channel::<serde_json::Value>();
    let (writer_tx, writer_rx) = mpsc::channel::<String>();

    let reader_thread = thread::spawn(move || {
        let reader = BufReader::new(stdout);
        for line in reader.lines() {
            match line {
                Ok(l) if !l.trim().is_empty() => {
                    if let Ok(val) = serde_json::from_str::<serde_json::Value>(&l) {
                        if reader_tx.send(val).is_err() {
                            break;
                        }
                    }
                }
                Err(_) => break,
                _ => {}
            }
        }
    });

    let writer_thread = thread::spawn(move || {
        let mut stdin = stdin;
        for msg in writer_rx {
            if writeln!(stdin, "{msg}").is_err() {
                break;
            }
            let _ = stdin.flush();
        }
    });

    let result = execute_acp_session(
        &app,
        &reader_rx,
        &writer_tx,
        prompt_text,
        image_data,
        image_mime_type,
    );

    drop(writer_tx);
    let _ = child.kill();
    let _ = child.wait();
    let _ = reader_thread.join();
    let _ = writer_thread.join();
    if let Some(t) = stderr_thread {
        let _ = t.join();
    }

    // On failure, fold in the last few lines of the agent's stderr so the user
    // sees the real cause instead of just a bare timeout. A key the agent
    // printed is hidden before the text leaves Rust (`acp_secrets`).
    crate::acp_secrets::scrub(&env_vars, result.map_err(|e| {
        let captured = stderr_buf
            .lock()
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        if captured.is_empty() {
            e
        } else {
            let mut tail: Vec<&str> = captured.lines().rev().take(8).collect();
            tail.reverse();
            format!("{e}\n\nAgent stderr:\n{}", tail.join("\n"))
        }
    }))
}

/// Resolve an agent command to something the OS can actually spawn.
///
/// On Windows, CLIs installed via npm/bun (npx, bunx, gemini, codex, the
/// claude-code ACP adapter, …) are `.cmd`/`.bat` shims rather than `.exe`
/// files. Rust's `Command` only appends `.exe` during PATH lookup, so a bare
/// `npx` never resolves. Search PATH ourselves using the common executable
/// extensions and return the concrete path. On other platforms the command is
/// returned unchanged.
fn resolve_agent_command(command: &str) -> String {
    #[cfg(windows)]
    {
        resolve_windows_command(command)
    }
    #[cfg(not(windows))]
    {
        command.to_string()
    }
}

#[cfg(windows)]
fn resolve_windows_command(command: &str) -> String {
    // An explicit path (relative or absolute) is trusted as-is.
    if command.contains('\\') || command.contains('/') {
        return command.to_string();
    }

    let lower = command.to_ascii_lowercase();
    let has_ext = [".exe", ".cmd", ".bat", ".com", ".ps1"]
        .iter()
        .any(|e| lower.ends_with(e));

    // `.exe` runs natively; `.cmd`/`.bat` are executed via cmd by Rust's std.
    // Skip `.ps1` (not directly spawnable) — npm/bun always emit a `.cmd` too.
    let candidates: Vec<String> = if has_ext {
        vec![command.to_string()]
    } else {
        [".exe", ".cmd", ".bat", ".com"]
            .iter()
            .map(|e| format!("{command}{e}"))
            .collect()
    };

    if let Some(paths) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&paths) {
            for name in &candidates {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return candidate.to_string_lossy().into_owned();
                }
            }
        }
    }

    // Fall back to the original so spawn surfaces a clear "not found" error.
    command.to_string()
}

fn execute_acp_session(
    app: &AppHandle,
    reader_rx: &mpsc::Receiver<serde_json::Value>,
    writer_tx: &mpsc::Sender<String>,
    prompt_text: String,
    image_data: Option<String>,
    image_mime_type: Option<String>,
) -> Result<String, String> {
    // 1. Initialize and detect which ACP/MCP capabilities the agent supports.
    send_msg(
        writer_tx,
        serde_json::json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": 1,
                "capabilities": {}
            }
        }),
    )?;
    let initialize_resp = wait_for_response(reader_rx, writer_tx, 1, 30)?;
    let supports_http_mcp = initialize_resp["result"]["agentCapabilities"]["mcpCapabilities"]
        ["http"]
        .as_bool()
        .unwrap_or(false);

    // 2. Create a session. Current ACP uses `session/new`; older adapters used
    // `newSession`, so keep a fallback for existing custom agent configs.
    let cwd = std::env::current_dir()
        .ok()
        .map(|path| path.to_string_lossy().into_owned())
        .unwrap_or_default();
    // The agent gets the bridge only when it is up, and with a token that is
    // valid for this session alone (revoked when `_session_token` drops).
    let bridge = app
        .try_state::<BridgeManager>()
        .map(|state| state.inner().clone());
    let bridge_port = bridge.as_ref().and_then(|manager| manager.running_port());
    let (mcp_servers, _session_token) = match (supports_http_mcp, bridge, bridge_port) {
        (true, Some(manager), Some(port)) => {
            let token = manager.mint_session_token("in-app agent");
            let servers = serde_json::json!([{
                "name": "backstage",
                "type": "http",
                "url": format!("http://127.0.0.1:{port}/mcp"),
                "headers": [{ "name": "Authorization", "value": format!("Bearer {token}") }]
            }]);
            (servers, Some(SessionToken { manager, token }))
        }
        _ => (serde_json::json!([]), None),
    };
    send_msg(
        writer_tx,
        serde_json::json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "session/new",
            "params": {
                "cwd": cwd,
                "mcpServers": mcp_servers
            }
        }),
    )?;
    let mut prompt_method = "session/prompt";
    let mut session_resp = wait_for_response_allow_error(reader_rx, writer_tx, 2, 30)?;
    if session_resp.get("error").is_some() {
        send_msg(
            writer_tx,
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": 20,
                "method": "newSession",
                "params": {}
            }),
        )?;
        session_resp = wait_for_response(reader_rx, writer_tx, 20, 30)?;
        prompt_method = "prompt";
    }
    let session_id = session_resp["result"]["sessionId"]
        .as_str()
        .ok_or("No sessionId in session response")?
        .to_string();

    // 3. Build prompt blocks
    let mut prompt_blocks = vec![serde_json::json!({
        "type": "text",
        "text": prompt_text
    })];
    if let (Some(data), Some(mime)) = (image_data, image_mime_type) {
        prompt_blocks.push(serde_json::json!({
            "type": "image",
            "data": data,
            "mimeType": mime
        }));
    }

    send_msg(
        writer_tx,
        serde_json::json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": prompt_method,
            "params": {
                "sessionId": session_id,
                "prompt": prompt_blocks
            }
        }),
    )?;

    // 4. Process messages until prompt response, handling tool calls along the way
    let mut collected_text = String::new();
    let deadline = Instant::now() + Duration::from_secs(120);

    loop {
        let now = Instant::now();
        if now >= deadline {
            return Err("ACP prompt timed out after 120s".to_string());
        }
        let remaining = deadline - now;
        let msg = reader_rx
            .recv_timeout(remaining)
            .map_err(|_| "ACP prompt timed out waiting for response".to_string())?;

        // Final response to the prompt request (id=3)
        if msg.get("id") == Some(&serde_json::json!(3)) {
            if let Some(err) = msg.get("error") {
                return Err(format!("ACP agent error: {err}"));
            }
            break;
        }

        let method = msg.get("method").and_then(|m| m.as_str());

        if method == Some("session/request_permission") {
            if let Some(req_id) = msg.get("id").cloned() {
                let option_id = reject_permission_option_id(&msg);
                send_msg(
                    writer_tx,
                    serde_json::json!({
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "result": { "optionId": option_id }
                    }),
                )?;
            }
            continue;
        }

        if method == Some("requestPermission") {
            if let Some(req_id) = msg.get("id").cloned() {
                send_msg(
                    writer_tx,
                    serde_json::json!({
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "result": { "selectedOption": "reject_once" }
                    }),
                )?;
            }
            continue;
        }

        if method == Some("session/update") || method == Some("sessionUpdate") {
            collect_agent_message_chunk(&msg, &mut collected_text);
        }
    }

    Ok(collected_text.trim().to_string())
}

/// A bridge token that lives as long as one agent session.
struct SessionToken {
    manager: BridgeManager,
    token: String,
}

impl Drop for SessionToken {
    fn drop(&mut self) {
        self.manager.revoke_session_token(&self.token);
    }
}

fn collect_agent_message_chunk(msg: &serde_json::Value, collected_text: &mut String) {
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

fn reject_permission_option_id(msg: &serde_json::Value) -> String {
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

fn send_msg(writer_tx: &mpsc::Sender<String>, msg: serde_json::Value) -> Result<(), String> {
    writer_tx
        .send(msg.to_string())
        .map_err(|_| "Failed to send message to agent (channel closed)".to_string())
}

fn wait_for_response(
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

fn wait_for_response_allow_error(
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
