// The MP4 export, with a stand-in for ffmpeg that keeps its files in memory.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { exportCanvasFramesToMp4, type Mp4Encoder } from "@/lib/video-encoder";
import { until } from "@/test-support/until";

/** `fetchFile` reads a blob with this; bun has none. */
class BytesReader {
  onload: (() => void) | null = null;
  result: ArrayBuffer | null = null;
  readAsArrayBuffer(blob: Blob): void {
    blob.arrayBuffer().then((buffer) => {
      this.result = buffer;
      this.onload?.();
    });
  }
}
const globals = globalThis as Record<string, unknown>;
const earlierReader = globals.FileReader;
globals.FileReader = BytesReader;
afterAll(() => {
  globals.FileReader = earlierReader;
});

const steps: string[] = [];
const files = new Set<string>();
let stop = new AbortController();
let onExec: (args: string[]) => Promise<number> = () => Promise.resolve(0);
/** ffmpeg does one thing at a time: the rest waits for this. */
let running: Promise<unknown> = Promise.resolve();

const ffmpeg = {
  writeFile: (name: string) => {
    steps.push("write");
    files.add(name);
    return Promise.resolve(true);
  },
  exec: (args: string[]) => {
    steps.push("exec");
    files.add(args.at(-1) ?? "");
    const work = onExec(args);
    running = work;
    return work;
  },
  readFile: () => Promise.resolve(Uint8Array.of(1, 2, 3)),
  deleteFile: async (name: string) => {
    await running;
    return files.delete(name);
  },
} as unknown as Mp4Encoder;

async function* threeFrames() {
  for (let i = 0; i < 3; i++) {
    await Promise.resolve();
    steps.push("draw");
    const canvas = {
      toBlob: (done: (blob: Blob) => void) => done(new Blob(["png"])),
    } as unknown as HTMLCanvasElement;
    yield { canvas, delay: 100 };
  }
}

const run = (load = () => Promise.resolve(ffmpeg)) =>
  exportCanvasFramesToMp4(
    threeFrames(),
    { width: 4, height: 2 },
    stop.signal,
    undefined,
    load
  );

beforeEach(() => {
  steps.length = 0;
  files.clear();
  stop = new AbortController();
  onExec = () => Promise.resolve(0);
  running = Promise.resolve();
});

describe("exportCanvasFramesToMp4", () => {
  test("hands over each frame before the next one is drawn", async () => {
    let args: string[] = [];
    onExec = (given) => {
      args = given;
      return Promise.resolve(0);
    };
    expect(await run()).toEqual(Uint8Array.of(1, 2, 3));
    expect(steps.join(" ")).toBe("draw write draw write draw write exec");
    expect(args.slice(0, 2)).toEqual(["-framerate", "10"]);
    expect(files.size).toBe(0);
  });

  test("Cancel does not wait for ffmpeg, which cleans up later", async () => {
    let finish: (code: number) => void = () => undefined;
    onExec = () => {
      queueMicrotask(() => stop.abort(new Error("cancelled")));
      return new Promise((resolve) => {
        finish = resolve;
      });
    };
    await expect(run()).rejects.toThrow("cancelled");
    expect(files.size).toBe(4);
    finish(0);
    await until(() => files.size === 0, "clean up after a cancel");
  });

  test("Cancel works while ffmpeg is still loading", async () => {
    const result = run(() => new Promise(() => undefined));
    stop.abort(new Error("cancelled"));
    await expect(result).rejects.toThrow("cancelled");
    expect(steps).toEqual([]);
  });
});
