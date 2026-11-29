import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  createHttpSource,
  createSeekFrameReader,
  openFrameReader,
  sourceFrameNumber,
} from "@/studio/lib/frame-reader";

// The byte source behind the decoder reader and the <video> seek reader, with
// fetch and the DOM replaced by in-memory fakes: no network, no timers that
// run (the load and seek timeouts are cleared or driven by a manual clock).

const BLOCK = 4 * 1024 * 1024;

const globals = globalThis as Record<string, unknown>;
const saved: Record<string, unknown> = {};
const SAVED_KEYS = [
  "fetch",
  "document",
  "VideoDecoder",
  "EncodedVideoChunk",
  "setTimeout",
  "clearTimeout",
];

beforeEach(() => {
  for (const key of SAVED_KEYS) {
    saved[key] = globals[key];
  }
});

afterEach(() => {
  for (const key of SAVED_KEYS) {
    globals[key] = saved[key];
  }
});

/** A file whose byte at position i is i mod 251, so any slice is checkable. */
const makeFile = (length: number): Uint8Array => {
  const file = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    file[i] = i % 251;
  }
  return file;
};

const expectSlice = (bytes: Uint8Array, offset: number, length: number) => {
  expect(bytes.byteLength).toBe(length);
  for (const i of [0, Math.floor(length / 2), length - 1]) {
    if (i >= 0 && i < length) {
      expect(bytes[i]).toBe((offset + i) % 251);
    }
  }
};

type Mode = "range" | "whole" | "whole-unknown-size" | "error";

interface FakeServer {
  requests: string[];
  cancelled: number;
  mode: Mode;
  failNext: number;
}

const serve = (file: Uint8Array, mode: Mode = "range"): FakeServer => {
  const server: FakeServer = { requests: [], cancelled: 0, mode, failNext: 0 };
  globals.fetch = (
    _url: string,
    init?: { headers?: Record<string, string> }
  ) => {
    const range = init?.headers?.Range ?? "";
    server.requests.push(range);
    if (server.failNext > 0 || server.mode === "error") {
      server.failNext -= 1;
      return Promise.resolve(new Response(null, { status: 500 }));
    }
    if (server.mode !== "range") {
      const stream = new ReadableStream<Uint8Array>({
        start: (controller) => {
          controller.enqueue(file);
          controller.close();
        },
        cancel: () => {
          server.cancelled += 1;
        },
      });
      const headers =
        server.mode === "whole"
          ? { "content-length": String(file.byteLength) }
          : undefined;
      return Promise.resolve(new Response(stream, { status: 200, headers }));
    }
    const match = /bytes=(\d+)-(\d+)/.exec(range);
    const start = Number(match?.[1] ?? 0);
    const end = Number(match?.[2] ?? 0);
    if (start >= file.byteLength) {
      return Promise.resolve(new Response(null, { status: 416 }));
    }
    return Promise.resolve(
      new Response(file.slice(start, Math.min(end + 1, file.byteLength)), {
        status: 206,
      })
    );
  };
  return server;
};

describe("http byte source", () => {
  test("reads inside one block cost one request", async () => {
    const file = makeFile(BLOCK + 1000);
    const server = serve(file);
    const source = createHttpSource("asset://display.mp4");
    expectSlice(await source.read(10, 100), 10, 100);
    expectSlice(await source.read(5000, 2000), 5000, 2000);
    expect(server.requests).toEqual([`bytes=0-${BLOCK - 1}`]);
  });

  test("a read across a block edge joins both blocks", async () => {
    const file = makeFile(BLOCK * 2 + 10);
    serve(file);
    const source = createHttpSource("asset://display.mp4");
    expectSlice(await source.read(BLOCK - 50, 100), BLOCK - 50, 100);
  });

  test("a read past the end of the file returns what exists", async () => {
    const file = makeFile(BLOCK + 300);
    serve(file);
    const source = createHttpSource("asset://display.mp4");
    expectSlice(await source.read(BLOCK + 200, 500), BLOCK + 200, 100);
    expect((await source.read(BLOCK * 3, 10)).byteLength).toBe(0);
  });

  test("an empty read asks for nothing", async () => {
    const server = serve(makeFile(10));
    const source = createHttpSource("asset://display.mp4");
    expect((await source.read(0, 0)).byteLength).toBe(0);
    expect((await source.read(5, -3)).byteLength).toBe(0);
    expect(server.requests).toEqual([]);
  });

  test("the block cache keeps the four most recent blocks", async () => {
    const file = makeFile(BLOCK * 6);
    const server = serve(file);
    const source = createHttpSource("asset://display.mp4");
    for (const index of [0, 1, 2, 3]) {
      await source.read(index * BLOCK, 10);
    }
    // Touch block 0 so block 1 is now the oldest, then load block 4.
    await source.read(0, 10);
    await source.read(4 * BLOCK, 10);
    expect(server.requests).toHaveLength(5);
    await source.read(0, 10);
    expect(server.requests).toHaveLength(5);
    await source.read(BLOCK, 10);
    expect(server.requests).toHaveLength(6);
  });

  test("a read larger than the cache is one request of its own", async () => {
    const file = makeFile(BLOCK * 5);
    const server = serve(file);
    const source = createHttpSource("asset://display.mp4");
    const length = BLOCK * 3 + 7;
    expectSlice(await source.read(100, length), 100, length);
    expect(server.requests).toEqual([`bytes=100-${100 + length - 1}`]);
  });

  test("a server that ignores ranges sends the file once and it is kept", async () => {
    const file = makeFile(BLOCK + 500);
    const server = serve(file, "whole");
    const source = createHttpSource("asset://display.mp4");
    expectSlice(await source.read(BLOCK + 10, 300), BLOCK + 10, 300);
    expectSlice(await source.read(3, 7), 3, 7);
    expect(server.requests).toHaveLength(1);
  });

  test("a whole file of unknown size is refused and its download stopped", async () => {
    const server = serve(makeFile(1000), "whole-unknown-size");
    const source = createHttpSource("asset://display.mp4");
    await expect(source.read(0, 10)).rejects.toThrow(
      "The recording cannot be read in parts"
    );
    expect(server.cancelled).toBe(1);
  });

  test("a failed block is not cached, so the next read tries again", async () => {
    const file = makeFile(2000);
    const server = serve(file);
    server.failNext = 1;
    const source = createHttpSource("asset://display.mp4");
    await expect(source.read(0, 10)).rejects.toThrow(
      "Reading the recording failed (500)"
    );
    expectSlice(await source.read(0, 10), 0, 10);
    expect(server.requests).toHaveLength(2);
  });
});

describe("source frame numbers", () => {
  test("a time on a frame boundary belongs to that frame despite float error", () => {
    // 0.29 * 100 is 28.999999999999996 and 4.35 * 100 is 434.99999999999994.
    expect(sourceFrameNumber(0.29, 100)).toBe(29);
    expect(sourceFrameNumber(4.35, 100)).toBe(435);
    expect(sourceFrameNumber(0.1, 30)).toBe(3);
    expect(sourceFrameNumber(0.0333, 30)).toBe(0);
    expect(sourceFrameNumber(0, 60)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Seek reader with a fake <video>
// ---------------------------------------------------------------------------

class FakeVideo extends EventTarget {
  crossOrigin = "";
  muted = false;
  preload = "";
  playsInline = false;
  videoWidth = 1280;
  videoHeight = 720;
  seeks: number[] = [];
  paused = false;
  loads = 0;
  failLoad = false;
  answerSeeks = true;
  private source = "";
  private time = 0;

  get src(): string {
    return this.source;
  }

  set src(value: string) {
    this.source = value;
    queueMicrotask(() => {
      this.dispatchEvent(new Event(this.failLoad ? "error" : "loadeddata"));
    });
  }

  get currentTime(): number {
    return this.time;
  }

  set currentTime(value: number) {
    this.time = value;
    this.seeks.push(value);
    if (this.answerSeeks) {
      queueMicrotask(() => this.dispatchEvent(new Event("seeked")));
    }
  }

  pause(): void {
    this.paused = true;
  }

  removeAttribute(name: string): void {
    if (name === "src") {
      this.source = "";
    }
  }

  load(): void {
    this.loads += 1;
  }
}

const installVideo = (setup: (video: FakeVideo) => void = () => undefined) => {
  const videos: FakeVideo[] = [];
  globals.document = {
    createElement: (tag: string) => {
      expect(tag).toBe("video");
      const video = new FakeVideo();
      setup(video);
      videos.push(video);
      return video;
    },
  };
  return videos;
};

describe("seek frame reader", () => {
  test("seeks once per source frame, to the middle of the frame", async () => {
    const videos = installVideo();
    const reader = await createSeekFrameReader("asset://cam.mp4", {
      fps: 30,
      durationMs: 1000,
    });
    expect(reader.kind).toBe("seek");
    // A 60 fps export asks twice per 30 fps source frame.
    for (let index = 0; index < 6; index++) {
      const frame = await reader.frameAt((index * 1000) / 60);
      expect(frame.width).toBe(1280);
      expect(frame.height).toBe(720);
    }
    const [video] = videos;
    expect(video.crossOrigin).toBe("anonymous");
    expect(video.muted).toBe(true);
    expect(video.seeks.map((t) => Math.round(t * 30 * 10) / 10)).toEqual([
      0.5, 1.5, 2.5,
    ]);
  });

  test("times before the start and after the end hold the first and last frame", async () => {
    const videos = installVideo();
    const reader = await createSeekFrameReader("asset://cam.mp4", {
      fps: 30,
      durationMs: 1000,
    });
    await reader.frameAt(-500);
    await reader.frameAt(99_000);
    await reader.frameAt(5000);
    expect(videos[0].seeks).toEqual([0.5 / 30, 29.5 / 30]);
  });

  test("a track without a usable frame rate is read at 60 fps", async () => {
    for (const fps of [0, Number.NaN, 0.5]) {
      const videos = installVideo();
      const reader = await createSeekFrameReader("asset://a.mp4", {
        fps,
        durationMs: 1000,
      });
      await reader.frameAt(500);
      expect(videos[0].seeks).toEqual([30.5 / 60]);
    }
  });

  test("a recording that does not load is reported", async () => {
    installVideo((video) => {
      video.failLoad = true;
    });
    await expect(
      createSeekFrameReader("asset://broken.mp4", { fps: 30, durationMs: 1000 })
    ).rejects.toThrow("Loading the recording failed");
  });

  test("a seek that never finishes times out instead of hanging", async () => {
    const timers: { run: () => void; delay: number }[] = [];
    globals.setTimeout = (run: () => void, delay: number) => {
      timers.push({ run, delay });
      return timers.length;
    };
    globals.clearTimeout = () => undefined;
    installVideo((video) => {
      video.answerSeeks = false;
    });
    const reader = await createSeekFrameReader("asset://a.mp4", {
      fps: 30,
      durationMs: 1000,
    });
    const pending = reader.frameAt(400);
    const seekTimer = timers.at(-1);
    expect(seekTimer?.delay).toBe(10_000);
    seekTimer?.run();
    await expect(pending).rejects.toThrow("Seeking the recording timed out");
  });

  test("close stops the video and frees its source", async () => {
    const videos = installVideo();
    const reader = await createSeekFrameReader("asset://a.mp4", {
      fps: 30,
      durationMs: 1000,
    });
    reader.close();
    expect(videos[0].paused).toBe(true);
    expect(videos[0].src).toBe("");
    expect(videos[0].loads).toBe(1);
  });
});

describe("choosing a reader", () => {
  test("without WebCodecs the seek reader is used", async () => {
    globals.VideoDecoder = undefined;
    globals.EncodedVideoChunk = undefined;
    const videos = installVideo();
    const reader = await openFrameReader("asset://a.mp4", {
      fps: 30,
      durationMs: 1000,
    });
    expect(reader.kind).toBe("seek");
    await reader.frameAt(100);
    expect(videos[0].seeks).toEqual([3.5 / 30]);
    reader.close();
    expect(videos[0].paused).toBe(true);
  });

  test("a file the decoder cannot parse falls back to seeking", async () => {
    globals.VideoDecoder = class {
      static isConfigSupported() {
        return Promise.resolve({ supported: true });
      }
    };
    globals.EncodedVideoChunk = class {};
    // Not an MP4: the demuxer finds no video track.
    serve(new Uint8Array(4096).fill(7));
    installVideo();
    const reader = await openFrameReader("asset://a.webm", {
      fps: 30,
      durationMs: 1000,
    });
    expect(reader.kind).toBe("seek");
  });
});
