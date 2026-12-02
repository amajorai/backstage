import { describe, expect, test } from "bun:test";
import {
  type ChunkSink,
  createChunkQueue,
} from "@/studio/recorder/chunk-queue";

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
}

const deferred = (): Deferred => {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

/** Lets every pending promise callback run, without any timer. */
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn++) {
    await Promise.resolve();
  }
};

/** A Blob whose bytes are only readable once the test releases them. */
const gatedBlob = (text: string, gate: Deferred): Blob => {
  const blob = new Blob([text]);
  const read = blob.arrayBuffer.bind(blob);
  Object.defineProperty(blob, "arrayBuffer", {
    value: async () => {
      await gate.promise;
      return await read();
    },
  });
  return blob;
};

const recordingSink = (
  options: { failAppends?: number; failOpen?: boolean } = {}
) => {
  const written: string[] = [];
  const calls: string[] = [];
  let failures = options.failAppends ?? 0;
  const sink: ChunkSink = {
    open: async () => {
      calls.push("open");
      if (options.failOpen) {
        throw new Error("disk full");
      }
      return "h1";
    },
    append: async (handle, bytes) => {
      // Yield once so an append is never synchronous.
      await Promise.resolve();
      if (failures > 0) {
        failures -= 1;
        throw new Error("append failed");
      }
      calls.push(`append:${handle}`);
      written.push(new TextDecoder().decode(bytes));
    },
    close: async (handle) => {
      calls.push(`close:${handle}`);
    },
  };
  return { sink, written, calls };
};

describe("chunk queue", () => {
  test("writes chunks in push order even when later ones read faster", async () => {
    const { sink, written, calls } = recordingSink();
    const queue = createChunkQueue(sink);
    const gateA = deferred();
    const gateB = deferred();
    const gateC = deferred();
    queue.push(gatedBlob("a", gateA));
    queue.push(gatedBlob("b", gateB));
    queue.push(new Blob([]));
    queue.push(gatedBlob("c", gateC));
    // Release the reads in reverse order: a queue that read chunks in
    // parallel would append c before b before a.
    gateC.resolve();
    await settle();
    gateB.resolve();
    await settle();
    gateA.resolve();
    await queue.close();
    expect(written).toEqual(["a", "b", "c"]);
    expect(calls[0]).toBe("open");
    expect(calls.filter((call) => call === "open").length).toBe(1);
    expect(calls.at(-1)).toBe("close:h1");
    expect(queue.written).toBe(3);
    expect(queue.error).toBeNull();
  });

  test("retries a failed append instead of dropping the chunk", async () => {
    const { sink, written } = recordingSink({ failAppends: 1 });
    const queue = createChunkQueue(sink);
    queue.push(new Blob(["a"]));
    queue.push(new Blob(["b"]));
    await queue.close();
    expect(written).toEqual(["a", "b"]);
    expect(queue.error).toBeNull();
  });

  test("stops and reports when a chunk cannot be written, never skipping it", async () => {
    const { sink, written } = recordingSink({ failAppends: 5 });
    const queue = createChunkQueue(sink);
    queue.push(new Blob(["a"]));
    queue.push(new Blob(["b"]));
    await queue.close();
    expect(written).toEqual([]);
    expect(queue.error).toBe("append failed");
  });

  test("an open failure is reported and close does not throw", async () => {
    const { sink } = recordingSink({ failOpen: true });
    const queue = createChunkQueue(sink);
    queue.push(new Blob(["a"]));
    await queue.close();
    expect(queue.error).toBe("disk full");
  });

  test("close is idempotent and ignores chunks pushed after it", async () => {
    const { sink, written, calls } = recordingSink();
    const queue = createChunkQueue(sink);
    queue.push(new Blob(["a"]));
    const first = queue.close();
    queue.push(new Blob(["late"]));
    await Promise.all([first, queue.close()]);
    expect(written).toEqual(["a"]);
    expect(calls.filter((call) => call.startsWith("close")).length).toBe(1);
  });

  test("a queue that never got a chunk opens no file", async () => {
    const { sink, calls } = recordingSink();
    const queue = createChunkQueue(sink);
    await queue.close();
    expect(calls).toEqual([]);
  });
});
