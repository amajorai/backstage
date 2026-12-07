import { invoke } from "@tauri-apps/api/core";
import { buildAgentEnv } from "@/lib/ai-providers/acp-env";
import type { AcpAgent } from "@/stores/use-app-settings-store";

export async function acpPrompt(
  agent: AcpAgent,
  promptText: string,
  imageData?: string,
  imageMimeType?: string
): Promise<string> {
  // Built per call and handed straight to the spawn: a key from Backstage's
  // secure storage is never kept in settings or in this module.
  const envVars = await buildAgentEnv(agent);

  return invoke<string>("acp_prompt", {
    agentCommand: agent.command,
    agentArgs: agent.args,
    envVars,
    promptText,
    imageData: imageData ?? null,
    imageMimeType: imageMimeType ?? null,
  });
}
