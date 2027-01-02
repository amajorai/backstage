import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import {
  answerToolCall,
  BOUND_TOOL_DOMAINS,
  TOOL_CALL_EVENT,
} from "@/lib/agent-tools/channel";
import type { AgentToolCall } from "@/lib/agent-tools/types";

/**
 * Runs the tool calls of agents (the in-app chat and external ones that come
 * in over the MCP bridge). Mount it once, in the main window only: every
 * mounted copy would answer the same call.
 */
export function useAcpToolRunner() {
  useEffect(() => {
    const unlistenPromise = listen<AgentToolCall>(TOOL_CALL_EVENT, (event) => {
      answerToolCall(event.payload).catch(() => undefined);
    });
    // The video and style tools are served by this build: tell Rust to list them.
    invoke("agent_tools_set_domains", {
      domains: [...BOUND_TOOL_DOMAINS],
    }).catch(() => undefined);

    return () => {
      unlistenPromise.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, []);
}
