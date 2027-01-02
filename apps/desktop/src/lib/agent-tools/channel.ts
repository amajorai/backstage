// The light end of the tool channel to Rust: what the app needs at its start.
// The handlers bring the video editor and the canvas renderer with them, so
// they load with the first call an agent makes.

import { invoke } from "@tauri-apps/api/core";
import { type AgentToolCall, errorMessage, fail } from "./types";

export const TOOL_CALL_EVENT = "agent-tool-call";

/** Optional tool domains this build serves (`agent_tools_set_domains`). */
export const BOUND_TOOL_DOMAINS = ["video", "style"] as const;

/** Answers one `agent-tool-call` event from Rust, also when nothing loads. */
export const answerToolCall = async (call: AgentToolCall): Promise<void> => {
  let run: typeof import("./index").runAgentTool;
  try {
    run = (await import("./index")).runAgentTool;
  } catch (error) {
    await invoke("agent_tool_result", {
      callId: call.callId,
      outcome: fail(errorMessage(error)),
    });
    return;
  }
  const outcome = await run(call);
  await invoke("agent_tool_result", { callId: call.callId, outcome });
};
