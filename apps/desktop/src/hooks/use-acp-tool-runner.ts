import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import { dispatchAgentToolCall, TOOL_CALL_EVENT } from "@/lib/agent-tools";
import type { AgentToolCall } from "@/lib/agent-tools/types";

/**
 * Runs the tool calls of agents (the in-app chat and external ones that come
 * in over the MCP bridge). Mount it once, in the main window only: every
 * mounted copy would answer the same call.
 */
export function useAcpToolRunner() {
  useEffect(() => {
    const unlistenPromise = listen<AgentToolCall>(TOOL_CALL_EVENT, (event) => {
      dispatchAgentToolCall(event.payload).catch(() => undefined);
    });

    return () => {
      unlistenPromise.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, []);
}
