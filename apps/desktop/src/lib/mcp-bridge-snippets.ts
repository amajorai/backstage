/**
 * Connect snippets for the local MCP bridge, shown in Settings.
 *
 * Pure functions with no Tauri import, so they run under `bun test`.
 *
 * Every snippet carries a `proof` field. "code-read" means the shape was read
 * in the other side's source code; "unverified" means it is written from
 * memory of that tool and was not run from here. The UI shows this label as
 * it is. Do not upgrade a label without running the snippet.
 */

export const TOKEN_PLACEHOLDER = "<BACKSTAGE_MCP_TOKEN>";
export const RYU_TOKEN_PLACEHOLDER = "<RYU_NODE_TOKEN>";
export const RYU_DEFAULT_CORE_URL = "http://127.0.0.1:7980";

export type SnippetProof = "code-read" | "unverified";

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
  proof: SnippetProof;
  title: string;
}

export interface SnippetInput {
  /** Absolute path of the Backstage executable, for stdio registrations. */
  exePath?: string | null;
  port: number;
  /** The real token, or null to render the placeholder. */
  token?: string | null;
}

export const PROOF_LABELS: Record<SnippetProof, string> = {
  "code-read": "Shape read in source code, not run from here",
  unverified: "Not verified against the current version",
};

export const bridgeUrl = (port: number): string =>
  `http://127.0.0.1:${port}/mcp`;

const tokenOrPlaceholder = (token?: string | null): string =>
  token && token.length > 0 ? token : TOKEN_PLACEHOLDER;

const claudeCodeCli = ({ port, token }: SnippetInput): ConnectSnippet => ({
  id: "claude-code-cli",
  group: "Claude Code",
  title: "Claude Code, one command",
  proof: "unverified",
  note: "The flag names are not checked against your Claude Code version. If the command is refused, use the JSON entry instead.",
  code: `claude mcp add --transport http --scope user backstage ${bridgeUrl(port)} --header "Authorization: Bearer ${tokenOrPlaceholder(token)}"`,
});

const claudeCodeJson = ({ port, token }: SnippetInput): ConnectSnippet => ({
  id: "claude-code-json",
  group: "Claude Code",
  title: "Claude Code, entry for mcpServers in ~/.claude.json",
  proof: "code-read",
  note: "This is the entry shape that Ryu's connector writes into ~/.claude.json for its own server.",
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
    proof: "unverified",
    note: "Option names are written from memory of the SDK. If the wildcard in allowedTools is not accepted, list the tool names one by one.",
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
  proof: "code-read",
  note: "The request shape is read in Ryu's code. Whether Ryu lets a stdio server reach 127.0.0.1 is not verified; if the tools do not appear, use the HTTP entry.",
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
  proof: "code-read",
  note: `The request shape is read in Ryu's code. Ryu refuses loopback addresses unless its Core was started with RYU_AGENT_EGRESS_ALLOW_HOSTS=127.0.0.1:${port}.`,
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
