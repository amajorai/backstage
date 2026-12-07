//! Tool calls of the Backstage agent, the model loop that runs in the main
//! window on a provider the user picked
//! (`src/lib/ai-providers/backstage-agent-runtime.ts`).
//!
//! The call goes through `tools::dispatch` like every other agent call: the
//! tool must be on offer in this build, the arguments are checked against its
//! schema, the policy and the permission prompt apply, and the call is
//! written to the audit log. Nothing here runs a tool on its own.
//!
//! Caller identity: `Caller::InApp`. The Backstage agent is "the assistant in
//! Backstage" of Settings > Agents, so it follows that row of the policy, the
//! same as an ACP agent started from the chat. A capture asks every time for
//! every caller (`permissions::clamp_mode`), and a "deny" row refuses. The
//! caller is fixed here; the window cannot pass another one.
//!
//! Only the app's own page in the main window may use the command
//! (`security::app_page_only`, `require_main_window`), so a web page that
//! ends up in a webview cannot reach the tools.

use serde_json::Value;
use tauri::{AppHandle, Webview};

use crate::tools::{dispatch, Caller, ToolOutcome, UnknownTool};

/// How the Backstage agent is named where a caller label is shown.
const CALLER_LABEL: &str = "Backstage agent";

/// Longest tool name a manifest declares. A longer name cannot exist, and it
/// is not repeated in the answer.
const MAX_TOOL_NAME_BYTES: usize = 64;

const NO_SUCH_TOOL: &str = "Backstage has no tool with this name";

/// What the model is told when the tool does not exist. The name is repeated
/// only when it looks like a tool name, so the answer cannot carry odd text.
fn unknown_tool_message(name: &str) -> String {
    let plain = !name.is_empty()
        && name.len() <= MAX_TOOL_NAME_BYTES
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    if plain {
        format!("Backstage has no tool named {name}")
    } else {
        NO_SUCH_TOOL.to_string()
    }
}

/// One tool call of the Backstage agent. The answer has the shape of an MCP
/// tool result (`{ content, isError, structuredContent? }`).
#[tauri::command]
pub async fn agent_tool_call_in_app(
    app: AppHandle,
    webview: Webview,
    name: String,
    arguments: Value,
) -> Result<Value, String> {
    crate::security::require_main_window(webview.label())?;
    if name.len() > MAX_TOOL_NAME_BYTES {
        return Ok(ToolOutcome::error(NO_SUCH_TOOL).to_mcp());
    }
    let caller = Caller::InApp {
        label: CALLER_LABEL.to_string(),
    };
    let outcome = match dispatch(&app, &caller, &name, arguments).await {
        Ok(outcome) => outcome,
        Err(UnknownTool) => ToolOutcome::error(unknown_tool_message(&name)),
    };
    Ok(outcome.to_mcp())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_backstage_agent_is_the_in_app_caller_of_the_policy() {
        let caller = Caller::InApp {
            label: CALLER_LABEL.to_string(),
        };
        assert_eq!(caller.kind(), "in-app");
    }

    #[test]
    fn an_unknown_tool_is_named_only_when_the_name_is_plain() {
        assert_eq!(
            unknown_tool_message("backstage_nope"),
            "Backstage has no tool named backstage_nope"
        );
        let too_long = "a".repeat(MAX_TOOL_NAME_BYTES + 1);
        for odd in ["", "a b", "x\n<script>", "na\u{ef}ve", too_long.as_str()] {
            assert_eq!(unknown_tool_message(odd), NO_SUCH_TOOL, "{odd:?}");
        }
    }

    #[test]
    fn every_tool_of_the_manifests_has_a_name_this_command_accepts() {
        for tool in crate::tools::all_tools() {
            assert!(tool.name.len() <= MAX_TOOL_NAME_BYTES, "{}", tool.name);
            assert_eq!(
                unknown_tool_message(&tool.name),
                format!("Backstage has no tool named {}", tool.name)
            );
        }
    }

    #[test]
    fn the_answer_has_the_shape_of_an_mcp_tool_result() {
        let answer = ToolOutcome::error(NO_SUCH_TOOL).to_mcp();
        assert_eq!(answer["isError"], true);
        assert_eq!(answer["content"][0]["type"], "text");
        assert_eq!(answer["content"][0]["text"], NO_SUCH_TOOL);
    }
}
