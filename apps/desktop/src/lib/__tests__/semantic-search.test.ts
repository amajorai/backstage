import { afterEach, describe, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const search = await import("@/lib/semantic-search");

afterEach(() => {
  fake.reset();
});

/** Answers every command with `reply` and returns the calls made. */
const answer = (reply: unknown) => {
  for (const command of [
    "store_embedding",
    "mark_embedding_failed",
    "delete_embedding",
    "delete_embeddings_batch",
    "search_similar_embeddings",
    "get_embedded_project_ids",
    "get_failed_embedding_ids",
    "get_embedding_stats",
    "get_failure_reasons",
    "reset_failed_embeddings",
    "clear_embeddings_other_model",
  ]) {
    fake.commands.set(command, () => reply);
  }
  return fake.calls;
};

describe("semantic search commands", () => {
  test("writes send the arguments the Rust commands take", async () => {
    const calls = answer(null);
    await search.storeEmbedding("p1", [0.1, 0.2], "model-a");
    await search.storeEmbedding("p2", [0.3]);
    await search.markEmbeddingFailed("p3", "no picture");
    await search.deleteEmbedding("p4");
    await search.deleteEmbeddingsBatch(["p5", "p6"]);
    await search.resetFailedEmbeddings();
    await search.clearEmbeddingsOtherModel("model-a");

    expect(calls).toEqual([
      {
        command: "store_embedding",
        args: { projectId: "p1", embedding: [0.1, 0.2], modelVersion: "model-a" },
      },
      {
        command: "store_embedding",
        args: { projectId: "p2", embedding: [0.3], modelVersion: undefined },
      },
      {
        command: "mark_embedding_failed",
        args: { projectId: "p3", reason: "no picture" },
      },
      { command: "delete_embedding", args: { projectId: "p4" } },
      { command: "delete_embeddings_batch", args: { projectIds: ["p5", "p6"] } },
      { command: "reset_failed_embeddings", args: {} },
      { command: "clear_embeddings_other_model", args: { currentModel: "model-a" } },
    ]);
  });

  test("an empty batch delete makes no call", async () => {
    const calls = answer(null);
    await search.deleteEmbeddingsBatch([]);
    expect(calls).toEqual([]);
  });

  test("reads return what the command returns", async () => {
    answer(["p1", "p2"]);
    expect(await search.searchSimilarEmbeddings([1, 2])).toEqual(["p1", "p2"]);
    expect(fake.calls[0]?.args).toEqual({ embedding: [1, 2], limit: 50 });
    await search.searchSimilarEmbeddings([1], 5);
    expect(fake.calls[1]?.args).toEqual({ embedding: [1], limit: 5 });
    expect(await search.getEmbeddedProjectIds()).toEqual(["p1", "p2"]);
    expect(await search.getFailedEmbeddingIds()).toEqual(["p1", "p2"]);

    answer({ embedded: 4, failed: 1 });
    expect(await search.getEmbeddingStats()).toEqual({ embedded: 4, failed: 1 });

    answer([{ reason: "timeout", count: 2 }]);
    expect(await search.getFailureReasons()).toEqual([
      { reason: "timeout", count: 2 },
    ]);
  });

  test("a failing command rejects", async () => {
    fake.commands.set("search_similar_embeddings", () => {
      throw new Error("vec0 missing");
    });
    await expect(search.searchSimilarEmbeddings([1])).rejects.toThrow(
      "vec0 missing"
    );
  });
});
