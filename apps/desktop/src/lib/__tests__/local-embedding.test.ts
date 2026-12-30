import { afterEach, describe, expect, test } from "bun:test";
import { file } from "bun";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const local = await import("@/lib/local-embedding");

afterEach(() => {
  fake.reset();
});

describe("local embedding commands", () => {
  test("each call sends the arguments the Rust command takes", async () => {
    fake.commands.set("embedding_model_status", () => ({
      installed: true,
      loaded: false,
    }));
    fake.commands.set("download_embedding_models", () => null);
    fake.commands.set("embed_image", () => [0.1, 0.2]);
    fake.commands.set("embed_text", () => [0.3]);
    fake.commands.set("set_embedding_idle_timeout", () => null);
    fake.commands.set("unload_embedding_models", () => null);

    expect(await local.getEmbeddingModelStatus()).toEqual({
      installed: true,
      loaded: false,
    });
    await local.downloadEmbeddingModels();
    expect(await local.embedImage("data:image/webp;base64,A")).toEqual([
      0.1, 0.2,
    ]);
    expect(await local.embedText("cats")).toEqual([0.3]);
    await local.setEmbeddingIdleTimeout(90);
    await local.unloadEmbeddingModels();

    expect(fake.calls).toEqual([
      { command: "embedding_model_status", args: {} },
      { command: "download_embedding_models", args: {} },
      { command: "embed_image", args: { dataUrl: "data:image/webp;base64,A" } },
      { command: "embed_text", args: { text: "cats" } },
      { command: "set_embedding_idle_timeout", args: { secs: 90 } },
      { command: "unload_embedding_models", args: {} },
    ]);
  });

  test("a second download joins the one that is going on", async () => {
    let finish: () => void = () => undefined;
    fake.commands.set(
      "download_embedding_models",
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    expect(local.runningEmbeddingDownload()).toBeNull();
    const first = local.downloadEmbeddingModels();
    const second = local.downloadEmbeddingModels();
    await Promise.resolve();
    expect(local.runningEmbeddingDownload()).not.toBeNull();
    expect(fake.calls).toHaveLength(1);
    finish();
    await Promise.all([first, second]);
    expect(local.runningEmbeddingDownload()).toBeNull();
  });

  test("a failed download can be started again", async () => {
    fake.commands.set("download_embedding_models", () => {
      throw new Error("offline");
    });
    await expect(local.downloadEmbeddingModels()).rejects.toThrow("offline");
    expect(local.runningEmbeddingDownload()).toBeNull();
    fake.commands.set("download_embedding_models", () => null);
    await expect(local.downloadEmbeddingModels()).resolves.toBeUndefined();
    expect(fake.calls).toHaveLength(2);
  });

  test("a failed unload is logged, not thrown; other failures reject", async () => {
    await expect(local.unloadEmbeddingModels()).resolves.toBeUndefined();
    await expect(local.embedText("x")).rejects.toThrow("unexpected command");
  });

  test("the model label matches the Rust CURRENT_MODEL_VERSION", async () => {
    const rust = await file(
      new URL("../../../src-tauri/src/embeddings.rs", import.meta.url)
    ).text();
    expect(rust).toContain(
      `CURRENT_MODEL_VERSION: &str = "${local.EMBEDDING_MODEL_VERSION}"`
    );
  });
});
