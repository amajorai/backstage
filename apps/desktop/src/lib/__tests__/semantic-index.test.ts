import { afterEach, describe, expect, test } from "bun:test";
import { installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeGemini } from "@/test-support/fake-gemini";
import { installFakeTauri } from "@/test-support/fake-tauri";

// The route for search reads the AI settings, and the settings stores read
// the browser while they load.
installFakeBrowser();
const fake = await installFakeTauri();
const gemini = await installFakeGemini();
const { failedOffline, searchNotReadyReason, searchProjectsByMeaning } =
  await import("@/lib/semantic-index");
const { useAiSettingsStore } = await import("@/stores/use-ai-settings-store");

const blankAi = useAiSettingsStore.getState();
const VECTOR = Array.from({ length: 768 }, (_, index) => (index % 4) / 4);

/**
 * Both providers at once: bun keeps module state across test files and the
 * provider caches whether this build has the local engine, so the local
 * commands and a Gemini key are served alike.
 */
const serveEngine = (ready: boolean) => {
  fake.commands.set("local_embeddings_available", () => true);
  fake.commands.set("embedding_model_status", () => ({ installed: ready }));
  fake.commands.set("secure_storage_retrieve", () => (ready ? "key" : null));
  fake.commands.set("secure_storage_exists", () => ready);
  fake.commands.set("embed_text", () => VECTOR);
  gemini.embed = () => VECTOR;
  fake.commands.set("search_similar_embeddings", () => ["b", "a"]);
};

const callsOf = (command: string) =>
  fake.calls.filter((call) => call.command === command);

afterEach(() => {
  // Settings > AI are read once and kept: each test starts unloaded, so its
  // own key decides whether a provider is ready.
  useAiSettingsStore.setState(blankAi, true);
  fake.reset();
  gemini.reset();
});

describe("searchProjectsByMeaning", () => {
  test("returns the nearest projects, best first", async () => {
    serveEngine(true);

    expect(await searchProjectsByMeaning("  red car  ")).toEqual(["b", "a"]);
    expect(callsOf("search_similar_embeddings")[0]?.args).toEqual({
      embedding: VECTOR,
      limit: 100,
    });
  });

  test("search that is not set up says why instead of finding nothing", async () => {
    serveEngine(false);

    const reason = await searchNotReadyReason();
    expect(reason).not.toBeNull();
    await expect(searchProjectsByMeaning("red car")).rejects.toThrow(
      reason ?? ""
    );
    expect(callsOf("search_similar_embeddings")).toEqual([]);
  });

  test("a failing index is an error, not an empty answer", async () => {
    serveEngine(true);
    fake.commands.set("search_similar_embeddings", () => {
      throw new Error("index locked");
    });

    await expect(searchProjectsByMeaning("red car")).rejects.toThrow(
      "index locked"
    );
  });
});

describe("failedOffline", () => {
  const cloud = { provider: "cloud", ready: true } as const;

  test("a provider search that failed offline is put down to the network", () => {
    expect(failedOffline(false, cloud)).toBe(true);
    expect(failedOffline(false, { provider: "gemini", ready: true })).toBe(
      true
    );
  });

  test("online, the error is the provider's own", () => {
    expect(failedOffline(true, cloud)).toBe(false);
  });

  test("search on this device works offline, so its error stands", () => {
    expect(failedOffline(false, { provider: "local", ready: true })).toBe(
      false
    );
  });

  test("search that is not set up keeps its reason", () => {
    expect(failedOffline(false, { provider: "cloud", ready: false })).toBe(
      false
    );
    expect(failedOffline(false, null)).toBe(false);
  });
});
