import { afterEach, beforeEach, describe, expect, test } from "bun:test";
// Every test passes its own key getter, so Security's keys.ts (which talks to
// Tauri) is never loaded here and no module mock can leak into other files.
import { AGENT_KEY_ENV, AgentKeyMissingError, buildAgentEnv } from "../acp-env";

const SECRET = "sk-test-0123456789-not-a-real-key";

type ConsoleMethod = "log" | "info" | "warn" | "error" | "debug";
const CONSOLE_METHODS: ConsoleMethod[] = [
  "log",
  "info",
  "warn",
  "error",
  "debug",
];

let printed: string[] = [];
const originals = new Map<ConsoleMethod, (...args: unknown[]) => void>();

beforeEach(() => {
  printed = [];
  for (const method of CONSOLE_METHODS) {
    originals.set(method, console[method]);
    console[method] = (...args: unknown[]) => {
      printed.push(args.map(String).join(" "));
    };
  }
});

afterEach(() => {
  for (const method of CONSOLE_METHODS) {
    const original = originals.get(method);
    if (original) {
      console[method] = original;
    }
  }
});

describe("ACP agent environment", () => {
  test("passes the agent's own variables, trimmed, and skips empty names", async () => {
    const env = await buildAgentEnv(
      {
        envVars: [
          { key: " FOO ", value: "bar" },
          { key: "  ", value: "ignored" },
          { key: "EMPTY", value: "" },
        ],
      },
      () => Promise.reject(new Error("not asked"))
    );
    expect(env).toEqual({ FOO: "bar", EMPTY: "" });
  });

  test("with the option off, the key store is never asked", async () => {
    const asked: string[] = [];
    await buildAgentEnv({ envVars: [] }, (provider) => {
      asked.push(provider);
      return Promise.resolve(SECRET);
    });
    expect(asked).toEqual([]);
  });

  test("Claude Code gets ANTHROPIC_API_KEY and Codex gets OPENAI_API_KEY", async () => {
    const keys = { anthropic: "anthropic-key", openai: "openai-key" };
    const claude = await buildAgentEnv(
      { envVars: [], useBackstageKey: "anthropic" },
      (provider) => Promise.resolve(keys[provider])
    );
    const codex = await buildAgentEnv(
      { envVars: [], useBackstageKey: "openai" },
      (provider) => Promise.resolve(keys[provider])
    );
    expect(claude).toEqual({ ANTHROPIC_API_KEY: "anthropic-key" });
    expect(codex).toEqual({ OPENAI_API_KEY: "openai-key" });
    expect(AGENT_KEY_ENV).toEqual({
      anthropic: "ANTHROPIC_API_KEY",
      openai: "OPENAI_API_KEY",
    });
  });

  test("Backstage's key wins over one typed into the agent form", async () => {
    const env = await buildAgentEnv(
      {
        envVars: [
          { key: "ANTHROPIC_API_KEY", value: "typed-key" },
          { key: "OTHER", value: "1" },
        ],
        useBackstageKey: "anthropic",
      },
      () => Promise.resolve(SECRET)
    );
    expect(env).toEqual({ ANTHROPIC_API_KEY: SECRET, OTHER: "1" });
  });

  test("a missing key stops the spawn with a message that never contains a key", async () => {
    let caught: unknown;
    try {
      await buildAgentEnv(
        {
          envVars: [{ key: "OPENAI_API_KEY", value: SECRET }],
          useBackstageKey: "openai",
        },
        () => Promise.resolve(null)
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AgentKeyMissingError);
    const message = (caught as Error).message;
    expect(message).toContain("OpenAI");
    expect(message).not.toContain(SECRET);
  });

  test("an unknown option value from a damaged settings file is ignored", async () => {
    const env = await buildAgentEnv(
      {
        envVars: [],
        useBackstageKey: "gemini" as unknown as "openai",
      },
      () => Promise.resolve(SECRET)
    );
    expect(env).toEqual({});
  });

  test("nothing is printed while a key is injected", async () => {
    await buildAgentEnv({ envVars: [], useBackstageKey: "anthropic" }, () =>
      Promise.resolve(SECRET)
    );
    expect(printed.join("\n")).not.toContain(SECRET);
    expect(printed).toEqual([]);
  });
});
