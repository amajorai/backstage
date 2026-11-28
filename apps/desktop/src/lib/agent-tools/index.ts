// The webview side of the tool registry: runs the handler of a tool call that
// Rust already checked (tool known, arguments valid, caller allowed) and hands
// the outcome back. Handlers per domain live next to this file; the manifests
// that declare the tools are in `src-tauri/tools/`.

import { invoke } from "@tauri-apps/api/core";
import { appImageHost } from "./app-host";
import { createImageHandlers } from "./image";
import {
  type AgentToolCall,
  errorMessage,
  fail,
  type ToolHandlerTable,
  type ToolOutcome,
} from "./types";

export const TOOL_CALL_EVENT = "agent-tool-call";

const handlers: ToolHandlerTable = {
  ...createImageHandlers(appImageHost),
};

/** Runs one tool call and never throws: a failure is an `isError` outcome. */
export const runAgentTool = async (
  call: Pick<AgentToolCall, "toolName" | "arguments">
): Promise<ToolOutcome> => {
  const handler = handlers[call.toolName];
  if (!handler) {
    return fail(`${call.toolName} has no handler in this build`);
  }
  try {
    return await handler(call.arguments ?? {});
  } catch (error) {
    return fail(errorMessage(error));
  }
};

/** Answers one `agent-tool-call` event from Rust. */
export const dispatchAgentToolCall = async (
  call: AgentToolCall
): Promise<void> => {
  const outcome = await runAgentTool(call);
  await invoke("agent_tool_result", { callId: call.callId, outcome });
};
