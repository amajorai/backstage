// The webview side of the tool registry: runs the handler of a tool call that
// Rust already checked (tool known, arguments valid, caller allowed). Handlers
// per domain live next to this file; the manifests that declare the tools are
// in `src-tauri/tools/`. `channel.ts` loads this file with the first call and
// hands the outcome back.

import { appImageHost } from "./app-host";
import { createImageHandlers } from "./image";
import { createStyleHandlers } from "./style";
import { appStyleHost } from "./style-host";
import {
  type AgentToolCall,
  errorMessage,
  fail,
  type ToolHandlerTable,
  type ToolOutcome,
} from "./types";
import { createVideoHandlers } from "./video";
import { appVideoHost } from "./video-host";

const handlers: ToolHandlerTable = {
  ...createImageHandlers(appImageHost),
  ...createVideoHandlers(appVideoHost),
  ...createStyleHandlers(appStyleHost),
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
