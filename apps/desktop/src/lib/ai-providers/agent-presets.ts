// ACP agent presets. A subscription (Claude, ChatGPT, Gemini, Copilot) is
// used only through the user's own installed CLI, which signs in by itself;
// Backstage never offers a claude.ai or ChatGPT login and never reuses their
// tokens. Commands checked against each tool's docs on 29 Nov 2026 (sources
// in the providers report).

import type { AcpAgent } from "@/stores/use-app-settings-store";

export interface AgentPreset
  extends Pick<AcpAgent, "name" | "command" | "args" | "envVars"> {
  /** The key "Use my API key from Backstage" passes, when the CLI can use one. */
  apiKeyProvider?: "anthropic" | "openai";
  docsUrl: string;
  /** One line under the preset: how the CLI signs in. */
  signIn: string;
}

export const AGENT_PRESETS: readonly AgentPreset[] = [
  {
    name: "Claude Code",
    command: "npx",
    args: ["-y", "@agentclientprotocol/claude-agent-acp"],
    envVars: [],
    apiKeyProvider: "anthropic",
    docsUrl: "https://github.com/zed-industries/claude-agent-acp",
    signIn:
      "Uses your Claude Code sign-in (Claude subscription) or your Anthropic API key.",
  },
  {
    name: "OpenAI Codex",
    command: "npx",
    args: ["-y", "@agentclientprotocol/codex-acp"],
    envVars: [],
    apiKeyProvider: "openai",
    docsUrl: "https://github.com/agentclientprotocol/codex-acp",
    signIn:
      "Uses your Codex sign-in (ChatGPT subscription) or your OpenAI API key.",
  },
  {
    name: "Gemini CLI",
    command: "gemini",
    args: ["--experimental-acp"],
    envVars: [],
    docsUrl:
      "https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/cli-reference.md",
    signIn: "Uses your Gemini CLI sign-in. Install the gemini command first.",
  },
  {
    name: "GitHub Copilot CLI",
    command: "copilot",
    args: ["--acp"],
    envVars: [],
    docsUrl: "https://docs.github.com/copilot/reference/acp-server",
    signIn:
      "Uses your GitHub Copilot subscription. Install the copilot command first.",
  },
  {
    name: "OpenCode",
    command: "opencode",
    args: ["acp"],
    envVars: [],
    docsUrl: "https://opencode.ai/docs/acp/",
    signIn: "Uses the providers set up in OpenCode.",
  },
  {
    name: "Qwen Code",
    command: "qwen",
    args: ["--acp"],
    envVars: [],
    docsUrl: "https://qwenlm.github.io/qwen-code-docs/en/users/integration-zed",
    signIn: "Uses your Qwen Code sign-in. Install the qwen command first.",
  },
  {
    name: "Cursor",
    command: "cursor-agent",
    args: ["acp"],
    envVars: [],
    docsUrl: "https://cursor.com/docs/cli/acp",
    signIn: "Uses your Cursor sign-in. Install the cursor-agent command first.",
  },
];

/** The preset an agent was made from, matched by command and arguments. */
export const presetForAgent = (
  agent: Pick<AcpAgent, "command" | "args">
): AgentPreset | undefined =>
  AGENT_PRESETS.find(
    (preset) =>
      preset.command === agent.command &&
      preset.args.join(" ") === agent.args.join(" ")
  );

/**
 * Agents saved with the old Zed adapter packages, which npm marks as
 * deprecated. Returns the args with the current package, or null when the
 * agent does not use an old package.
 */
export const LEGACY_ADAPTERS: Record<string, string> = {
  "@zed-industries/claude-code-acp": "@agentclientprotocol/claude-agent-acp",
  "@zed-industries/claude-agent-acp": "@agentclientprotocol/claude-agent-acp",
  "@zed-industries/codex-acp": "@agentclientprotocol/codex-acp",
};

export const upgradedAdapterArgs = (
  args: readonly string[]
): string[] | null => {
  let changed = false;
  const next = args.map((arg) => {
    const replacement = LEGACY_ADAPTERS[arg];
    if (replacement) {
      changed = true;
      return replacement;
    }
    return arg;
  });
  return changed ? next : null;
};
