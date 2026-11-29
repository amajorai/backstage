// The environment an ACP agent process starts with. With "Use my API key
// from Backstage" on, the stored Anthropic or OpenAI key is added as the
// variable the CLI reads. The key is fetched through Security's
// `getProviderKeyForAgentEnv` at spawn time, passed only to the child
// process, and never stored, logged or put in an error.

import type { AcpAgent } from "@/stores/use-app-settings-store";

export type AgentKeyProvider = "anthropic" | "openai";

export const AGENT_KEY_ENV: Record<AgentKeyProvider, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
};

const AGENT_KEY_NAMES: Record<AgentKeyProvider, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
};

export const isAgentKeyProvider = (value: unknown): value is AgentKeyProvider =>
  value === "anthropic" || value === "openai";

export class AgentKeyMissingError extends Error {
  constructor(provider: AgentKeyProvider) {
    super(
      `No ${AGENT_KEY_NAMES[provider]} key is saved in Backstage. Add one in Settings > AI, or turn off "Use my API key from Backstage" for this agent.`
    );
    this.name = "AgentKeyMissingError";
  }
}

export const buildAgentEnv = async (
  agent: Pick<AcpAgent, "envVars" | "useBackstageKey">,
  getKey: (provider: AgentKeyProvider) => Promise<string | null> = async (
    provider
  ) => {
    // Loaded on use, so code that never injects a key never loads the store.
    const { getProviderKeyForAgentEnv } = await import("./keys");
    return getProviderKeyForAgentEnv(provider);
  }
): Promise<Record<string, string>> => {
  const env: Record<string, string> = {};
  for (const { key, value } of agent.envVars) {
    if (key.trim()) {
      env[key.trim()] = value;
    }
  }
  const provider = agent.useBackstageKey;
  if (isAgentKeyProvider(provider)) {
    const apiKey = await getKey(provider);
    if (!apiKey) {
      throw new AgentKeyMissingError(provider);
    }
    // Backstage's key wins over a variable typed into the agent's form, so
    // the switch does what it says.
    env[AGENT_KEY_ENV[provider]] = apiKey;
  }
  return env;
};
