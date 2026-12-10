import { describe, expect, test } from "bun:test";
import {
  bridgeUrl,
  buildConnectSnippets,
  isValidBridgePort,
  TOKEN_PLACEHOLDER,
} from "@/lib/mcp-bridge-snippets";

const PORT = 41_234;
const TOKEN = "tok_abcdefghijklmnopqrstuvwxyz0123456789_-ABCD";
const UNFINISHED_WORDS = /verified|from memory|experimental/i;

describe("mcp bridge snippets", () => {
  test("the url is loopback by address with the given port", () => {
    expect(bridgeUrl(PORT)).toBe("http://127.0.0.1:41234/mcp");
  });

  test("without a token no snippet contains a secret, only the placeholder", () => {
    const snippets = buildConnectSnippets({ port: PORT, token: null });
    for (const snippet of snippets) {
      expect(snippet.code).not.toContain(TOKEN);
      expect(snippet.code).toContain(String(PORT));
    }
    const cli = snippets.find((s) => s.id === "claude-code-cli");
    expect(cli?.code).toContain(`Bearer ${TOKEN_PLACEHOLDER}`);
    const sdk = snippets.find((s) => s.id === "claude-agent-sdk");
    expect(sdk?.code).toContain("process.env.BACKSTAGE_MCP_TOKEN");
  });

  test("with a token every snippet carries it", () => {
    const snippets = buildConnectSnippets({
      port: PORT,
      token: TOKEN,
      exePath: "C:\\Program Files\\Backstage\\backstage.exe",
    });
    for (const snippet of snippets) {
      expect(snippet.code).toContain(TOKEN);
      expect(snippet.code).not.toContain(TOKEN_PLACEHOLDER);
    }
  });

  test("the stdio registration for Ryu appears only with an executable path", () => {
    const without = buildConnectSnippets({ port: PORT });
    expect(without.some((s) => s.id === "ryu-stdio")).toBe(false);
    const withExe = buildConnectSnippets({
      port: PORT,
      exePath: "/opt/backstage",
    });
    const stdio = withExe.find((s) => s.id === "ryu-stdio");
    expect(stdio).toBeDefined();
    expect(stdio?.code).toContain('"mcp-stdio"');
    expect(stdio?.code).toContain(`"${PORT}"`);
  });

  test("the Claude Code JSON entry parses and has the http shape", () => {
    const json = buildConnectSnippets({ port: PORT, token: TOKEN }).find(
      (s) => s.id === "claude-code-json"
    );
    const parsed = JSON.parse(json?.code ?? "{}") as {
      backstage: { type: string; url: string; headers: Record<string, string> };
    };
    expect(parsed.backstage.type).toBe("http");
    expect(parsed.backstage.url).toBe(bridgeUrl(PORT));
    expect(parsed.backstage.headers.Authorization).toBe(`Bearer ${TOKEN}`);
  });

  test("every snippet has a plain note that says what to do", () => {
    const snippets = buildConnectSnippets({
      port: PORT,
      exePath: "/opt/backstage",
    });
    for (const snippet of snippets) {
      expect(snippet.note.length).toBeGreaterThan(0);
      expect(snippet.note).not.toMatch(UNFINISHED_WORDS);
    }
  });

  test("the Ryu HTTP entry names the host Ryu must allow", () => {
    const http = buildConnectSnippets({ port: PORT }).find(
      (s) => s.id === "ryu-http"
    );
    expect(http?.note).toContain(
      `RYU_AGENT_EGRESS_ALLOW_HOSTS=127.0.0.1:${PORT}`
    );
  });

  test("port validation", () => {
    expect(isValidBridgePort(37_842)).toBe(true);
    expect(isValidBridgePort(1024)).toBe(false);
    expect(isValidBridgePort(65_535)).toBe(false);
    expect(isValidBridgePort(Number.NaN)).toBe(false);
    expect(isValidBridgePort(4000.5)).toBe(false);
  });
});
