import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createDecoderReader } from "@/studio/lib/frame-reader/decoder-reader";
import type { ByteSource } from "@/studio/lib/mp4-demux";
import type { Mp4VideoTrack } from "@/studio/lib/mp4-demux/track";

// A stand-in for the WebCodecs decoder that behaves like a hardware decoder:
// it hands out at most POOL frames and waits until one is closed, and a flush
// ends only after the last frame went out. A reader that waits for the flush
// before it takes the remaining frames never gets them.

const POOL = 3;
const FRAME_US = 33_333;

interface FakeFrame {
  timestamp: number;
  displayWidth: number;
  displayHeight: number;
  close: () => void;
}

interface FakeChunk {
  type: "key" | "delta";
  timestamp: number;
}

const stats = { open: 0, maxOpen: 0, decoded: 0 };

class FakeDecoder extends EventTarget {
  state: "unconfigured" | "configured" | "closed" = "unconfigured";
  decodeQueueSize = 0;
  private pending: FakeChunk[] = [];
  private readonly flushes: Array<{
    resolve: () => void;
    reject: (e: Error) => void;
  }> = [];
  private scheduled = false;
  private readonly output: (frame: FakeFrame) => void;

  constructor(init: { output: (frame: FakeFrame) => void }) {
    super();
    this.output = init.output;
  }

  configure(): void {
    this.state = "configured";
  }

  decode(chunk: FakeChunk): void {
    this.pending.push(chunk);
    this.decodeQueueSize = this.pending.length;
    stats.decoded += 1;
    this.schedule();
  }

  flush(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.flushes.push({ resolve, reject });
      this.schedule();
    });
  }

  reset(): void {
    this.pending = [];
    this.decodeQueueSize = 0;
    this.abortFlushes();
    this.state = "unconfigured";
  }

  close(): void {
    this.pending = [];
    this.abortFlushes();
    this.state = "closed";
  }

  private abortFlushes(): void {
    for (const flush of this.flushes.splice(0)) {
      flush.reject(new Error("Aborted"));
    }
  }

  private schedule(): void {
    if (this.scheduled) {
      return;
    }
    this.scheduled = true;
    // A microtask, not a timer: the decoder still answers asynchronously.
    queueMicrotask(() => {
      this.scheduled = false;
      if (this.state === "configured") {
        this.pump();
      }
    });
  }

  private pump(): void {
    // One frame per turn, in presentation order, while the pool has room.
    if (this.pending.length > 0 && stats.open < POOL) {
      this.pending.sort((a, b) => a.timestamp - b.timestamp);
      const chunk = this.pending.shift();
      this.decodeQueueSize = this.pending.length;
      this.dispatchEvent(new Event("dequeue"));
      if (chunk) {
        stats.open += 1;
        stats.maxOpen = Math.max(stats.maxOpen, stats.open);
        let closed = false;
        this.output({
          timestamp: chunk.timestamp,
          displayWidth: 1920,
          displayHeight: 1080,
          close: () => {
            if (!closed) {
              closed = true;
              stats.open -= 1;
              this.schedule();
            }
          },
        });
      }
      this.schedule();
      return;
    }
    if (this.pending.length === 0) {
      for (const flush of this.flushes.splice(0)) {
        flush.resolve();
      }
    }
  }
}

class FakeChunkClass {
  type: "key" | "delta";
  timestamp: number;
  constructor(init: FakeChunk) {
    this.type = init.type;
    this.timestamp = init.timestamp;
  }
}

const makeTrack = (count: number): Mp4VideoTrack => ({
  codec: "avc1.640028",
  description: new Uint8Array(8),
  width: 1920,
  height: 1080,
  samples: Array.from({ length: count }, (_, index) => ({
    offset: index * 10,
    size: 10,
    dtsUs: index * FRAME_US,
    ptsUs: index * FRAME_US,
    durationUs: FRAME_US,
    keyframe: index === 0,
  })),
});

const source: ByteSource = {
  read: (_offset, length) => Promise.resolve(new Uint8Array(length)),
};

const globals = globalThis as Record<string, unknown>;
let savedDecoder: unknown;
let savedChunk: unknown;

beforeEach(() => {
  savedDecoder = globals.VideoDecoder;
  savedChunk = globals.EncodedVideoChunk;
  globals.VideoDecoder = FakeDecoder;
  globals.EncodedVideoChunk = FakeChunkClass;
  stats.open = 0;
  stats.maxOpen = 0;
  stats.decoded = 0;
});

afterEach(() => {
  globals.VideoDecoder = savedDecoder;
  globals.EncodedVideoChunk = savedChunk;
});

const timestampOf = (frame: { image: unknown }): number =>
  (frame.image as FakeFrame).timestamp;

describe("decoder frame reader", () => {
  test("reads every frame up to the end of the file", async () => {
    const count = 24;
    const reader = createDecoderReader(source, makeTrack(count), {
      codec: "avc1.640028",
    });
    const seen: number[] = [];
    for (let index = 0; index < count; index++) {
      seen.push(timestampOf(await reader.frameAt((index * FRAME_US) / 1000)));
    }
    expect(seen).toEqual(
      Array.from({ length: count }, (_, index) => index * FRAME_US)
    );
    reader.close();
    expect(stats.open).toBe(0);
  }, 5000);

  test("holds the last frame past the end and can go back", async () => {
    const count = 12;
    const reader = createDecoderReader(source, makeTrack(count), {
      codec: "avc1.640028",
    });
    const last = (count - 1) * FRAME_US;
    expect(timestampOf(await reader.frameAt(last / 1000))).toBe(last);
    expect(timestampOf(await reader.frameAt(60_000))).toBe(last);
    // Going back restarts the decoder while its flush is still pending or
    // done: the aborted flush must not count as a failure.
    expect(timestampOf(await reader.frameAt((3 * FRAME_US) / 1000))).toBe(
      3 * FRAME_US
    );
    expect(timestampOf(await reader.frameAt(last / 1000))).toBe(last);
    reader.close();
    expect(stats.open).toBe(0);
  }, 5000);

  test("never holds more frames than the decoder's pool", async () => {
    const count = 30;
    const reader = createDecoderReader(source, makeTrack(count), {
      codec: "avc1.640028",
    });
    for (let index = 0; index < count; index++) {
      await reader.frameAt((index * FRAME_US) / 1000);
    }
    reader.close();
    expect(stats.maxOpen).toBeLessThanOrEqual(POOL);
  }, 5000);
});
