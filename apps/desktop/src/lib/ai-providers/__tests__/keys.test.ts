import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { PROVIDERS } from "../catalog";
import { createProviderKeys, ProviderKeyError, storageNameFor } from "../keys";

// Not a real key. It only has to be findable in anything that leaks it.
const SECRET = "sk-test-KEYS-0123456789-not-a-real-key";

/** The entry Rust keeps the allowed custom origin in (`secure_entry.rs`). */
const CUSTOM_ENDPOINT_ENTRY = "ai_custom_endpoint_origin";

interface Call {
  args: Record<string, unknown>;
  command: string;
}

/**
 * An in-memory secure storage with the commands of `secure_storage.rs`. Like
 * the real one it refuses the reserved entry by name; only the command of
 * `custom_endpoint.rs` removes it.
 */
const fakeStorage = (initial: Record<string, string> = {}) => {
  const entries = new Map<string, string>(Object.entries(initial));
  const calls: Call[] = [];
  const invoke = (command: string, args: Record<string, unknown>) => {
    calls.push({ command, args });
    if (command === "provider_http_forget_custom_endpoint") {
      entries.delete(CUSTOM_ENDPOINT_ENTRY);
      return Promise.resolve(null);
    }
    const name = String(args.key);
    if (name.toLowerCase() === CUSTOM_ENDPOINT_ENTRY) {
      return Promise.reject("Invalid storage key");
    }
    switch (command) {
      case "secure_storage_retrieve":
        return Promise.resolve(entries.get(name) ?? null);
      case "secure_storage_store":
        entries.set(name, String(args.value));
        return Promise.resolve(null);
      case "secure_storage_remove_encrypted":
        return Promise.resolve(entries.delete(name));
      case "secure_storage_exists":
        return Promise.resolve(entries.has(name));
      default:
        return Promise.reject(new Error(`unexpected command ${command}`));
    }
  };
  return { entries, calls, invoke };
};

/** A storage whose every command fails with a message that repeats what it was given. */
const leakyFailingInvoke =
  (prefix: string) => (command: string, args: Record<string, unknown>) =>
    Promise.reject(
      new Error(`${prefix} ${command} ${JSON.stringify(args)} ${SECRET}`)
    );

const caught = async (work: () => Promise<unknown>): Promise<unknown> => {
  try {
    await work();
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
};

/** Everything an error can show: message, stack, JSON and its own fields. */
const everythingIn = (error: unknown): string => {
  if (!(error instanceof Error)) {
    return String(error);
  }
  return [
    error.name,
    error.message,
    error.stack ?? "",
    String(error),
    JSON.stringify(error),
    Object.getOwnPropertyNames(error)
      .map((name) =>
        String((error as unknown as Record<string, unknown>)[name])
      )
      .join("\n"),
  ].join("\n");
};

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

describe("provider id to storage name", () => {
  test("Google keeps the entry an earlier version wrote", () => {
    expect(storageNameFor("google")).toBe("gemini_api_key");
  });

  test("every other key provider gets its own namespaced entry", () => {
    const names = new Set<string>();
    for (const provider of PROVIDERS) {
      if (provider.id === "google") {
        continue;
      }
      const name = storageNameFor(provider.id);
      expect(name).toBe(`ai_provider_key_${provider.id}`);
      names.add(name);
    }
    expect(names.size).toBe(PROVIDERS.length - 1);
    expect(names.has(CUSTOM_ENDPOINT_ENTRY)).toBe(false);
  });

  test("ids that could name another entry are refused before storage is touched", async () => {
    const storage = fakeStorage({ mcp_bridge_token: "bridge-secret" });
    const keys = createProviderKeys(storage.invoke);
    const hostile = [
      "",
      "gemini_api_key",
      "mcp_bridge_token",
      "../openai",
      "openai/../../mcp_bridge_token",
      "openai\u0000",
      "OpenAI",
      " openai",
      "openai ",
      "constructor",
      "__proto__",
      "toString",
      "a".repeat(33),
      "unknown-provider",
      "ai_provider_key_openai",
    ];
    for (const id of hostile) {
      for (const work of [
        () => keys.getProviderKey(id),
        () => keys.hasProviderKey(id),
        () => keys.setProviderKey(id, SECRET),
        () => keys.removeProviderKey(id),
      ]) {
        const error = await caught(work);
        expect(error).toBeInstanceOf(ProviderKeyError);
        expect((error as ProviderKeyError).code).toBe("invalid-provider");
      }
    }
    expect(storage.calls).toEqual([]);
    expect(storage.entries.get("mcp_bridge_token")).toBe("bridge-secret");
  });

  test("a value that is not a string is refused, not coerced", async () => {
    const storage = fakeStorage();
    const keys = createProviderKeys(storage.invoke);
    const notStrings: unknown[] = [null, undefined, 7, ["openai"], {}];
    for (const id of notStrings) {
      const error = await caught(() => keys.getProviderKey(id as string));
      expect((error as ProviderKeyError).code).toBe("invalid-provider");
    }
    expect(storage.calls).toEqual([]);
  });
});

describe("saving, reading and removing", () => {
  test("a saved key is read back from the provider's own entry", async () => {
    const storage = fakeStorage();
    const keys = createProviderKeys(storage.invoke);
    await keys.setProviderKey("openai", `  ${SECRET}\n`);
    expect(storage.entries.get("ai_provider_key_openai")).toBe(SECRET);
    expect(await keys.getProviderKey("openai")).toBe(SECRET);
    expect(await keys.hasProviderKey("openai")).toBe(true);
    expect(await keys.hasProviderKey("anthropic")).toBe(false);
    expect(await keys.getProviderKey("anthropic")).toBeNull();
  });

  test("a Gemini key from before the provider layer is the Google key", async () => {
    const storage = fakeStorage({ gemini_api_key: SECRET });
    const keys = createProviderKeys(storage.invoke);
    expect(await keys.hasProviderKey("google")).toBe(true);
    expect(await keys.getProviderKey("google")).toBe(SECRET);
  });

  test("removing the Google key deletes the old gemini_api_key entry", async () => {
    const storage = fakeStorage({
      gemini_api_key: SECRET,
      ai_provider_key_openai: "sk-other",
    });
    const keys = createProviderKeys(storage.invoke);
    await keys.removeProviderKey("google");
    expect(storage.entries.has("gemini_api_key")).toBe(false);
    expect(await keys.hasProviderKey("google")).toBe(false);
    expect(await keys.getProviderKey("google")).toBeNull();
    // Nothing else goes with it.
    expect(storage.entries.get("ai_provider_key_openai")).toBe("sk-other");
  });

  test("removing a key that is not there is not an error", async () => {
    const keys = createProviderKeys(fakeStorage().invoke);
    await keys.removeProviderKey("groq");
    expect(await keys.hasProviderKey("groq")).toBe(false);
  });

  test("removing the custom endpoint also withdraws its permission", async () => {
    const storage = fakeStorage({
      ai_provider_key_custom: SECRET,
      [CUSTOM_ENDPOINT_ENTRY]: "https://llm.example.com",
      ai_provider_key_openai: "sk-other",
    });
    const keys = createProviderKeys(storage.invoke);
    await keys.removeProviderKey("openai");
    expect(storage.entries.has(CUSTOM_ENDPOINT_ENTRY)).toBe(true);
    await keys.removeProviderKey("custom");
    expect(storage.entries.has("ai_provider_key_custom")).toBe(false);
    expect(storage.entries.has(CUSTOM_ENDPOINT_ENTRY)).toBe(false);
    // The window never names the reserved entry: its own commands refuse it.
    for (const call of storage.calls) {
      expect(call.args.key).not.toBe(CUSTOM_ENDPOINT_ENTRY);
    }
  });

  test("local providers have no key and never touch storage", async () => {
    const storage = fakeStorage();
    const keys = createProviderKeys(storage.invoke);
    for (const id of ["ollama", "lmstudio"]) {
      expect(await keys.getProviderKey(id)).toBeNull();
      expect(await keys.hasProviderKey(id)).toBe(false);
      await keys.removeProviderKey(id);
      const error = await caught(() => keys.setProviderKey(id, SECRET));
      expect((error as ProviderKeyError).code).toBe("invalid-provider");
    }
    expect(storage.calls).toEqual([]);
  });

  test("an empty or whitespace entry counts as no key", async () => {
    const keys = createProviderKeys(
      fakeStorage({ ai_provider_key_openai: "   " }).invoke
    );
    expect(await keys.getProviderKey("openai")).toBeNull();
  });
});

describe("what counts as a key", () => {
  test("keys that could break out of an HTTP header are not saved", async () => {
    const storage = fakeStorage();
    const keys = createProviderKeys(storage.invoke);
    const bad = [
      "",
      "   ",
      "sk-one\r\nX-Injected: 1",
      "sk one",
      "sk-\u0000",
      "sk-é",
      "k".repeat(4097),
    ];
    for (const key of bad) {
      const error = await caught(() => keys.setProviderKey("openai", key));
      expect((error as ProviderKeyError).code).toBe("invalid-key");
    }
    expect(storage.entries.size).toBe(0);
  });

  test("a stored value that is not header safe is not handed out", async () => {
    const stored = `${SECRET}\r\nX-Injected: 1`;
    const keys = createProviderKeys(
      fakeStorage({ ai_provider_key_openai: stored }).invoke
    );
    const error = await caught(() => keys.getProviderKey("openai"));
    expect((error as ProviderKeyError).code).toBe("invalid-key");
    expect(everythingIn(error)).not.toContain(SECRET);
  });
});

describe("keys never leave through errors or the console", () => {
  test("a failing storage that echoes its input does not leak the key", async () => {
    const keys = createProviderKeys(leakyFailingInvoke("Failed to store"));
    const failures = [
      await caught(() => keys.setProviderKey("openai", SECRET)),
      await caught(() => keys.getProviderKey("openai")),
      await caught(() => keys.hasProviderKey("openai")),
      await caught(() => keys.removeProviderKey("openai")),
      await caught(() => keys.getProviderKeyForAgentEnv("openai")),
    ];
    for (const error of failures) {
      expect(error).toBeInstanceOf(ProviderKeyError);
      expect((error as ProviderKeyError).code).toBe("storage-failed");
      expect(everythingIn(error)).not.toContain(SECRET);
      expect(everythingIn(error)).not.toContain("Failed to store");
    }
    expect(printed.join("\n")).not.toContain(SECRET);
    expect(printed).toEqual([]);
  });

  test("the key passed as the provider id by mistake is not echoed", async () => {
    const keys = createProviderKeys(fakeStorage().invoke);
    const error = await caught(() => keys.setProviderKey(SECRET, "openai"));
    expect((error as ProviderKeyError).code).toBe("invalid-provider");
    expect(everythingIn(error)).not.toContain(SECRET);
    expect(printed).toEqual([]);
  });

  test("a refused key is not echoed", async () => {
    const keys = createProviderKeys(fakeStorage().invoke);
    const error = await caught(() =>
      keys.setProviderKey("openai", `${SECRET} with spaces`)
    );
    expect(everythingIn(error)).not.toContain(SECRET);
  });

  test("storage that did not start is reported as such, for strings and errors", async () => {
    for (const failure of [
      "Secure storage not initialized",
      new Error("Secure storage not initialized"),
    ]) {
      const keys = createProviderKeys(() => Promise.reject(failure));
      const error = await caught(() => keys.getProviderKey("anthropic"));
      expect((error as ProviderKeyError).code).toBe("storage-unavailable");
      expect((error as ProviderKeyError).message).toContain(
        "Nothing was deleted"
      );
    }
  });

  test("saving and reading print nothing", async () => {
    const keys = createProviderKeys(fakeStorage().invoke);
    await keys.setProviderKey("anthropic", SECRET);
    await keys.getProviderKey("anthropic");
    await keys.getProviderKeyForAgentEnv("anthropic");
    await keys.removeProviderKey("anthropic");
    expect(printed).toEqual([]);
  });
});

describe("keys for an agent process", () => {
  test("only Anthropic and OpenAI keys can be asked for", async () => {
    const storage = fakeStorage({
      ai_provider_key_anthropic: "sk-ant-test",
      ai_provider_key_openai: "sk-oai-test",
      gemini_api_key: SECRET,
      ai_provider_key_groq: SECRET,
    });
    const keys = createProviderKeys(storage.invoke);
    expect(await keys.getProviderKeyForAgentEnv("anthropic")).toBe(
      "sk-ant-test"
    );
    expect(await keys.getProviderKeyForAgentEnv("openai")).toBe("sk-oai-test");
    for (const other of ["google", "groq", "custom", "gemini_api_key"]) {
      const before = storage.calls.length;
      const error = await caught(() =>
        keys.getProviderKeyForAgentEnv(other as "openai")
      );
      expect((error as ProviderKeyError).code).toBe("invalid-provider");
      expect(storage.calls.length).toBe(before);
    }
  });

  test("no saved key is null, so the caller can say which key is missing", async () => {
    const keys = createProviderKeys(fakeStorage().invoke);
    expect(await keys.getProviderKeyForAgentEnv("anthropic")).toBeNull();
  });
});
