/**
 * Connect snippets for the local MCP bridge, shown in Settings.
 *
 * Pure functions with no Tauri import, so they run under `bun test`.
 *
 * The Claude Code command, the ~/.claude.json entry and the Agent SDK
 * options follow the Claude Code docs for remote HTTP servers with a
 * bearer header. The Ryu requests follow Ryu Core's /api/mcp/servers route.
 */

export const TOKEN_PLACEHOLDER = "<BACKSTAGE_MCP_TOKEN>";
export const RYU_TOKEN_PLACEHOLDER = "<RYU_NODE_TOKEN>";
export const RYU_DEFAULT_CORE_URL = "http://127.0.0.1:7980";

export type SnippetId =
  | "claude-code-cli"
  | "claude-code-json"
  | "claude-agent-sdk"
  | "ryu-stdio"
  | "ryu-http";

export interface ConnectSnippet {
  code: string;
  group: "Claude Code" | "Claude Agent SDK" | "Ryu";
  id: SnippetId;
  note: string;
  title: string;
}

export interface SnippetInput {
  /** Absolute path of the Backstage executable, for stdio registrations. */
  exePath?: string | null;
  port: number;
  /** The real token, or null to render the placeholder. */
  token?: string | null;
}

export const bridgeUrl = (port: number): string =>
  `http://127.0.0.1:${port}/mcp`;

const tokenOrPlaceholder = (token?: string | null): string =>
  token && token.length > 0 ? token : TOKEN_PLACEHOLDER;

const claudeCodeCli = ({ port, token }: SnippetInput): ConnectSnippet => ({
  id: "claude-code-cli",
  group: "Claude Code",
  title: "Claude Code, one command",
  note: "Run this once in a terminal. With --scope user, Backstage is there in every project.",
  code: `claude mcp add --transport http --scope user backstage ${bridgeUrl(port)} --header "Authorization: Bearer ${tokenOrPlaceholder(token)}"`,
});

const claudeCodeJson = ({ port, token }: SnippetInput): ConnectSnippet => ({
  id: "claude-code-json",
  group: "Claude Code",
  title: "Claude Code, entry for mcpServers in ~/.claude.json",
  note: "Or add this under mcpServers in ~/.claude.json yourself, then restart Claude Code.",
  code: JSON.stringify(
    {
      backstage: {
        type: "http",
        url: bridgeUrl(port),
        headers: { Authorization: `Bearer ${tokenOrPlaceholder(token)}` },
      },
    },
    null,
    2
  ),
});

/** Source text of a template literal that reads the token from the environment. */
const ENV_TOKEN_EXPRESSION = [
  "`Bearer $",
  "{process.env.BACKSTAGE_MCP_TOKEN}`",
].join("");

const claudeAgentSdk = ({ port, token }: SnippetInput): ConnectSnippet => {
  const authorization =
    token && token.length > 0 ? `"Bearer ${token}"` : ENV_TOKEN_EXPRESSION;
  return {
    id: "claude-agent-sdk",
    group: "Claude Agent SDK",
    title: "Claude Agent SDK (TypeScript)",
    note: "The wildcard in allowedTools lets the agent use every Backstage tool without asking each time.",
    code: [
      'import { query } from "@anthropic-ai/claude-agent-sdk";',
      "",
      "for await (const message of query({",
      '  prompt: "Make the title bigger and show me a screenshot",',
      "  options: {",
      "    mcpServers: {",
      "      backstage: {",
      '        type: "http",',
      `        url: "${bridgeUrl(port)}",`,
      `        headers: { Authorization: ${authorization} },`,
      "      },",
      "    },",
      '    allowedTools: ["mcp__backstage__*"],',
      "  },",
      "})) {",
      "  console.log(message);",
      "}",
    ].join("\n"),
  };
};

const ryuStdio = (
  { port, token }: SnippetInput,
  exePath: string
): ConnectSnippet => ({
  id: "ryu-stdio",
  group: "Ryu",
  title: "Ryu, register Backstage as a stdio MCP server",
  note: "Send this to Ryu Core. If the Backstage tools do not show up in Ryu, use the HTTP entry instead.",
  code: [
    `POST ${RYU_DEFAULT_CORE_URL}/api/mcp/servers`,
    `Authorization: Bearer ${RYU_TOKEN_PLACEHOLDER}`,
    "Content-Type: application/json",
    "",
    JSON.stringify(
      {
        name: "backstage",
        command: exePath,
        args: ["mcp-stdio", "--port", String(port)],
        env: { BACKSTAGE_MCP_TOKEN: tokenOrPlaceholder(token) },
        description: "Drive the Backstage studio",
      },
      null,
      2
    ),
  ].join("\n"),
});

const ryuHttp = ({ port, token }: SnippetInput): ConnectSnippet => ({
  id: "ryu-http",
  group: "Ryu",
  title: "Ryu, register Backstage over HTTP",
  note: `Send this to Ryu Core. Ryu blocks local addresses unless Ryu Core starts with RYU_AGENT_EGRESS_ALLOW_HOSTS=127.0.0.1:${port}.`,
  code: [
    `POST ${RYU_DEFAULT_CORE_URL}/api/mcp/servers`,
    `Authorization: Bearer ${RYU_TOKEN_PLACEHOLDER}`,
    "Content-Type: application/json",
    "",
    JSON.stringify(
      {
        name: "backstage",
        type: "http",
        url: bridgeUrl(port),
        headers: { Authorization: `Bearer ${tokenOrPlaceholder(token)}` },
        description: "Drive the Backstage studio",
      },
      null,
      2
    ),
  ].join("\n"),
});

/**
 * All snippets for the given port. With `token: null` every snippet shows a
 * placeholder, so nothing secret is rendered until the user asks for it.
 */
export const buildConnectSnippets = (input: SnippetInput): ConnectSnippet[] => {
  const snippets: ConnectSnippet[] = [
    claudeCodeCli(input),
    claudeCodeJson(input),
    claudeAgentSdk(input),
  ];
  if (input.exePath) {
    snippets.push(ryuStdio(input, input.exePath));
  }
  snippets.push(ryuHttp(input));
  return snippets;
};

export const MIN_BRIDGE_PORT = 1025;
export const MAX_BRIDGE_PORT = 65_534;

export const isValidBridgePort = (port: number): boolean =>
  Number.isInteger(port) && port >= MIN_BRIDGE_PORT && port <= MAX_BRIDGE_PORT;
