import { describe, expect, test } from "bun:test";
import { create } from "zustand";
import {
  createJobQueue,
  type JobItem,
  type JobQueueOptions,
  type JobQueueSlice,
} from "@/stores/create-job-queue";

interface TestItem extends JobItem {
  name: string;
  stage?: string;
  result?: string;
}

interface TestQueue extends JobQueueSlice<TestItem> {
  add: (names: string[]) => void;
}

function makeQueue(options: JobQueueOptions<TestItem>) {
  return create<TestQueue>()((set, get) => {
    const { slice, enqueue } = createJobQueue<TestItem>(set, get, options);
    return {
      ...slice,
      add: (names) => enqueue(names.map((name) => ({ name }))),
    };
  });
}

/** Waits until every queued job has settled. */
async function settle(store: ReturnType<typeof makeQueue>) {
  for (let i = 0; i < 50 && store.getState().isProcessing; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

describe("createJobQueue", () => {
  test("runs items one at a time in order and merges the result", async () => {
    const order: string[] = [];
    let running = 0;
    const store = makeQueue({
      run: async (item) => {
        running++;
        expect(running).toBe(1);
        order.push(item.name);
        await Promise.resolve();
        running--;
        return { result: item.name.toUpperCase() };
      },
    });
    store.getState().add(["a", "b"]);
    store.getState().add(["c"]);
    await settle(store);

    expect(order).toEqual(["a", "b", "c"]);
    const { queue } = store.getState();
    expect(queue.map((i) => i.status)).toEqual(["done", "done", "done"]);
    expect(queue.map((i) => i.result)).toEqual(["A", "B", "C"]);
    expect(new Set(queue.map((i) => i.id)).size).toBe(3);
  });

  test("patches a running item and marks failures with the error", async () => {
    const errors: unknown[] = [];
    const stages: (string | undefined)[] = [];
    const store = makeQueue({
      run: async (item, update) => {
        update({ stage: "working" });
        stages.push(store.getState().queue[0]?.stage);
        if (item.name === "bad") throw new Error("boom");
        return undefined;
      },
      onError: (error) => errors.push(error),
    });
    store.getState().add(["bad", "good"]);
    await settle(store);

    expect(stages[0]).toBe("working");
    const [bad, good] = store.getState().queue;
    expect(bad?.status).toBe("error");
    expect(bad?.error).toBe("boom");
    expect(good?.status).toBe("done");
    expect(errors).toHaveLength(1);
  });

  test("regression: the error shown is the message, without an Error: prefix", async () => {
    const store = makeQueue({
      run: async (item) => {
        if (item.name === "thrown text") throw "Quota reached";
        throw new TypeError("Image not found");
      },
    });
    store.getState().add(["error object", "thrown text"]);
    await settle(store);

    expect(store.getState().queue.map((i) => i.error)).toEqual([
      "Image not found",
      "Quota reached",
    ]);
  });

  test("removes items and clears only finished ones", async () => {
    const store = makeQueue({ run: () => new Promise(() => undefined) });
    store.getState().add(["first", "second", "third"]);
    const [first, second] = store.getState().queue;
    expect(first?.status).toBe("processing");

    store.getState().removeFromQueue(second?.id ?? "");
    expect(store.getState().queue.map((i) => i.name)).toEqual([
      "first",
      "third",
    ]);

    store.setState({
      queue: store
        .getState()
        .queue.map((i) => (i.name === "third" ? { ...i, status: "done" } : i)),
    });
    store.getState().clearCompleted();
    expect(store.getState().queue.map((i) => i.name)).toEqual(["first"]);
  });
});
