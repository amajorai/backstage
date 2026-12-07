// An ACP agent as Settings > Agents saves it.

export interface AcpAgentEnvVar {
  key: string;
  value: string;
}

export interface AcpAgent {
  args: string[];
  command: string;
  envVars: AcpAgentEnvVar[];
  id: string;
  name: string;
  /**
   * Pass the Anthropic or OpenAI key saved in Backstage to the agent as
   * ANTHROPIC_API_KEY / OPENAI_API_KEY at spawn. Only the choice is stored,
   * never the key. Missing on agents saved before this option: off.
   */
  useBackstageKey?: "anthropic" | "openai";
}
