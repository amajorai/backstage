import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeGemini } from "@/test-support/fake-gemini";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";

// The route for search reads the AI settings, and the settings stores read
// the browser while they load.
installFakeBrowser();
const fake = await installFakeTauri();
const gemini = await installFakeGemini();
const { useEmbeddingStore } = await import("@/stores/use-embedding-store");
const { getActiveEmbeddingModelVersion } = await import(
  "@/lib/embedding-provider"
);
const { useAiSettingsStore } = await import("@/stores/use-ai-settings-store");

const blank = useEmbeddingStore.getState();
const blankAi = useAiSettingsStore.getState();
const embedding = () => useEmbeddingStore.getState();
// Search keeps 768 numbers per vector and refuses a provider's answer of
// another length.
const VECTOR = Array.from({ length: 768 }, (_, index) => (index % 4) / 4);

/**
 * The engine side of both providers. bun keeps module state across test
 * files and the provider caches whether this build has the local engine, so
 * the test serves the local commands and a Gemini key alike and asks which
 * model version the run uses.
 */
const serveEngine = (options: { ready?: boolean } = {}) => {
  const ready = options.ready ?? true;
  const embedded = new Set<string>();
  const failed = new Map<string, string>();
  fake.commands.set("local_embeddings_available", () => true);
  fake.commands.set("embedding_model_status", () => ({ installed: ready }));
  fake.commands.set("secure_storage_retrieve", () => (ready ? "key" : null));
  fake.commands.set("secure_storage_exists", () => ready);
  fake.commands.set("embed_image", () => VECTOR);
  gemini.embed = () => VECTOR;
  fake.commands.set("store_embedding", (args) => {
    embedded.add(String(args.projectId));
  });
  fake.commands.set("mark_embedding_failed", (args) => {
    failed.set(String(args.projectId), String(args.reason));
  });
  fake.commands.set("get_embedded_project_ids", () => [...embedded]);
  fake.commands.set("delete_embedding", (args) => {
    embedded.delete(String(args.projectId));
  });
  fake.commands.set("delete_embeddings_batch", (args) => {
    for (const id of args.projectIds as string[]) {
      embedded.delete(id);
    }
  });
  return { embedded, failed };
};

const writePreview = (id: string) =>
  fake.writeText(`${APP_DATA_DIR}/thumbnails/${id}/preview.webp`, "webp");

const callsOf = (command: string) =>
  fake.calls.filter((call) => call.command === command);

beforeEach(() => {
  useEmbeddingStore.setState(blank, true);
});

afterEach(() => {
  // Settings > AI are read once and kept: each test starts unloaded, so its
  // own key decides whether a provider is ready.
  useAiSettingsStore.setState(blankAi, true);
  fake.reset();
  gemini.reset();
});

describe("embedSingle", () => {
  test("stores the vector with the active model version", async () => {
    const engine = serveEngine();
    writePreview("a");

    expect(await embedding().embedSingle("a")).toBeNull();

    expect(callsOf("store_embedding")[0]?.args).toEqual({
      projectId: "a",
      embedding: VECTOR,
      modelVersion: await getActiveEmbeddingModelVersion(),
    });
    expect(engine.embedded.has("a")).toBe(true);
    expect([...embedding().embeddedIds]).toEqual(["a"]);
  });

  test("a project without a preview is reported, not stored", async () => {
    serveEngine();
    expect(await embedding().embedSingle("gone")).toBe(
      "No image found for gone"
    );
    expect(callsOf("store_embedding")).toEqual([]);
  });

  test("a failed embed is marked failed with its reason", async () => {
    const engine = serveEngine();
    writePreview("a");
    fake.commands.set("store_embedding", () => {
      throw new Error("vector table missing");
    });

    expect(await embedding().embedSingle("a")).toBe("vector table missing");
    expect(engine.failed.get("a")).toBe("vector table missing");
    expect(embedding().embeddedIds.size).toBe(0);
  });
});

describe("checkAndEmbedMissing", () => {
  test("embeds only the missing projects and reports progress", async () => {
    const engine = serveEngine();
    engine.embedded.add("done");
    for (const id of ["a", "b", "c", "d"]) {
      writePreview(id);
    }
    const seen: { current: number; failed: number }[] = [];

    await embedding().checkAndEmbedMissing(
      ["done", "a", "b", "c", "d", "no-preview"],
      ({ current, failed }) => seen.push({ current, failed })
    );

    expect(
      callsOf("store_embedding")
        .map((c) => c.args.projectId)
        .sort()
    ).toEqual(["a", "b", "c", "d"]);
    expect(seen.map((p) => p.current)).toEqual([1, 2, 3, 4, 5]);
    expect(seen.at(-1)?.failed).toBe(1);
    expect(embedding().isEmbedding).toBe(false);
    expect(embedding().progress).toEqual({ current: 5, total: 5, failed: 1 });
    expect([...embedding().embeddedIds].sort()).toEqual([
      "a",
      "b",
      "c",
      "d",
      "done",
    ]);
  });

  test("nothing missing only loads the embedded ids", async () => {
    const engine = serveEngine();
    engine.embedded.add("a");

    await embedding().checkAndEmbedMissing(["a"]);

    expect([...embedding().embeddedIds]).toEqual(["a"]);
    expect(embedding().progress.total).toBe(0);
    expect(callsOf("store_embedding")).toEqual([]);
  });

  test("a provider that is not ready embeds nothing", async () => {
    serveEngine({ ready: false });
    writePreview("a");

    await embedding().checkAndEmbedMissing(["a"]);

    expect(callsOf("get_embedded_project_ids")).toEqual([]);
    expect(callsOf("store_embedding")).toEqual([]);
    expect(embedding().isEmbedding).toBe(false);
  });

  test("a second call while a run is going does nothing", async () => {
    serveEngine();
    useEmbeddingStore.setState({ isEmbedding: true });

    await embedding().checkAndEmbedMissing(["a"]);

    expect(fake.calls).toEqual([]);
  });

  test("a call during a run waits for it, then indexes what is new", async () => {
    serveEngine();
    for (const id of ["a", "b"]) {
      writePreview(id);
    }

    const first = embedding().checkAndEmbedMissing(["a"]);
    const second = embedding().checkAndEmbedMissing(["a", "b"]);
    await Promise.all([first, second]);

    // Each project is embedded once, and the one added later is not skipped.
    expect(
      callsOf("store_embedding")
        .map((c) => c.args.projectId)
        .sort()
    ).toEqual(["a", "b"]);
    expect(embedding().isEmbedding).toBe(false);
  });

  test("a finished run tells open searches once", async () => {
    serveEngine();
    for (const id of ["a", "b", "c", "d"]) {
      writePreview(id);
    }

    await embedding().checkAndEmbedMissing(["a", "b", "c", "d"]);

    expect(embedding().indexVersion).toBe(blank.indexVersion + 1);
  });

  test("a run that throws does not leave the index busy", async () => {
    serveEngine();
    writePreview("a");
    useEmbeddingStore.setState({
      embedSingle: () => Promise.reject(new Error("engine stopped")),
    });

    await expect(embedding().checkAndEmbedMissing(["a"])).rejects.toThrow(
      "engine stopped"
    );

    expect(embedding().isEmbedding).toBe(false);
    expect(embedding().indexVersion).toBe(blank.indexVersion + 1);
  });
});

describe("remove", () => {
  test("drops one or many ids from the store and the index", async () => {
    const engine = serveEngine();
    for (const id of ["a", "b", "c"]) {
      engine.embedded.add(id);
    }
    await embedding().loadEmbeddedIds();

    await embedding().removeEmbedding("a");
    await embedding().removeEmbeddingsBatch(["b", "c"]);

    expect(embedding().embeddedIds.size).toBe(0);
    expect(engine.embedded.size).toBe(0);
  });

  test("a failed delete keeps the id", async () => {
    serveEngine();
    useEmbeddingStore.setState({ embeddedIds: new Set(["a"]) });
    fake.commands.set("delete_embedding", () => {
      throw new Error("busy");
    });

    await embedding().removeEmbedding("a");

    expect([...embedding().embeddedIds]).toEqual(["a"]);
  });
});

describe("scheduleEmbed", () => {
  test("embeds later, not in the caller's turn", async () => {
    const engine = serveEngine();
    writePreview("a");
    const embedSingle = embedding().embedSingle;
    const finished = new Promise<string | null>((resolve) => {
      useEmbeddingStore.setState({
        embedSingle: (id) =>
          embedSingle(id).then((result) => {
            resolve(result);
            return result;
          }),
      });
    });

    embedding().scheduleEmbed("a");
    expect(engine.embedded.size).toBe(0);

    expect(await finished).toBeNull();
    expect(engine.embedded.has("a")).toBe(true);
  });

  test("an embed outside a run tells open searches", async () => {
    serveEngine();
    writePreview("a");

    expect(await embedding().embedSingle("a")).toBeNull();

    expect(embedding().indexVersion).toBe(blank.indexVersion + 1);
  });

  test("saves during an embed fold into one more embed", async () => {
    serveEngine();
    writePreview("a");
    const embedSingle = embedding().embedSingle;
    let runs = 0;
    const secondRun = new Promise<void>((resolve) => {
      useEmbeddingStore.setState({
        embedSingle: async (id) => {
          runs += 1;
          const result = await embedSingle(id);
          if (runs === 2) {
            resolve();
          }
          return result;
        },
      });
    });

    embedding().scheduleEmbed("a");
    embedding().scheduleEmbed("a");
    embedding().scheduleEmbed("a");
    await secondRun;
    // Long enough for a third run to start if one were wrongly scheduled.
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(runs).toBe(2);
  });
});
