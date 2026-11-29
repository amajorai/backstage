// App side of the Backstage agent: picks the model from Settings > AI, lists
// the tools this build serves, and hands every tool call to Rust.

import { invoke } from "@tauri-apps/api/core";
import { allTools, type ToolManifestEntry } from "@/lib/agent-tools/manifest";
import { fail, type ToolOutcome } from "@/lib/agent-tools/types";
import { logger } from "@/lib/logger";
import { loadAiSettings } from "@/stores/use-ai-settings-store";
import {
  type BackstageAgentReply,
  type ChatTurn,
  runBackstageAgentTurn,
} from "./backstage-agent";
import { connectProvider, providerModels } from "./sdk";
import { FeatureRouteError } from "./text";

/**
 * Tauri command that runs one tool call for the in-app Backstage agent
 * through `tools::dispatch` with an in-app caller, so the schema check, the
 * tool policy, the permission prompt and the audit log all apply. It lives
 * in Security owned Rust (see the providers report, "For Security"); until it
 * exists every tool call fails with a clear message and nothing runs.
 */
export const IN_APP_TOOL_COMMAND = "agent_tool_call_in_app";

let toolCommandMissing = false;

export const runInAppTool = async (
  name: string,
  args: Record<string, unknown>
): Promise<ToolOutcome> => {
  if (toolCommandMissing) {
    return fail(
      "This build of Backstage cannot run tools for the Backstage agent yet. Use an ACP agent for app control."
    );
  }
  try {
    return await invoke<ToolOutcome>(IN_APP_TOOL_COMMAND, {
      name,
      arguments: args,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("not found") || message.includes("unknown command")) {
      toolCommandMissing = true;
      return fail(
        "This build of Backstage cannot run tools for the Backstage agent yet. Use an ACP agent for app control."
      );
    }
    return fail(message);
  }
};

/** The tools this build serves right now (optional domains may be off). */
export const availableAgentTools = async (): Promise<ToolManifestEntry[]> => {
  const tools = allTools();
  try {
    const listed = await invoke<{ name: string }[]>("agent_tools_list");
    const names = new Set(listed.map((entry) => entry.name));
    return tools.filter((entry) => names.has(entry.name));
  } catch (error) {
    logger.warn({ err: error }, "[Backstage agent] Tool list unavailable");
    return [];
  }
};

export const sendToBackstageAgent = async (
  history: readonly ChatTurn[],
  abortSignal?: AbortSignal
): Promise<BackstageAgentReply> => {
  const { settings, isReady } = await loadAiSettings();
  const route = settings.agentModel;
  if (!route) {
    throw new FeatureRouteError(
      "Pick a provider and model for the Backstage agent in Settings > AI."
    );
  }
  if (!isReady(route.providerId)) {
    throw new FeatureRouteError(
      "The Backstage agent's provider has no key. Add one in Settings > AI."
    );
  }
  const connection = await connectProvider(
    route.providerId,
    settings.endpoints
  );
  const models = await providerModels(connection);
  return await runBackstageAgentTurn({
    model: models.language(route.modelId),
    history,
    tools: await availableAgentTools(),
    runTool: runInAppTool,
    abortSignal,
  });
};
