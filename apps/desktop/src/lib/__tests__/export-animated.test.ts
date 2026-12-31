// A long animation as GIF: one frame at a time, and Cancel works in between.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { installFakeBrowser, sourceImage } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";

// The toast library adds its CSS when it loads if a document exists, so it
// loads before the browser fakes. Its messages are not shown here.
const { toast } = await import("@yusufceng1z/ding-react");
const { dismiss, error, loading, success } = toast;
Object.assign(toast, {
  dismiss: () => undefined,
  error: () => "toast-1",
  loading: () => "toast-1",
  success: () => "toast-1",
});
afterAll(() => {
  Object.assign(toast, { dismiss, error, loading, success });
});

installFakeBrowser();
const fake = await installFakeTauri();

const canvases: { height: number; width: number }[] = [];
/** The most canvases that held pixels at one time. */
let mostHeld = 0;
let encoded = 0;
let onEncode: (count: number) => void = () => undefined;

const createCanvas = () => {
  const calls = {
    // Only the GIF encoder reads the pixels
    getImageData: (_x: number, _y: number, width: number, height: number) => {
      encoded++;
      const held = canvases.filter((canvas) => canvas.width > 0).length;
      mostHeld = Math.max(mostHeld, held);
      onEncode(encoded);
      return { data: new Uint8ClampedArray(width * height * 4) };
    },
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  };
  const context = new Proxy(calls, {
    get: (target, name) =>
      name in target ? Reflect.get(target, name) : () => undefined,
    set: () => true,
  });
  const canvas = { width: 0, height: 0, getContext: () => context };
  canvases.push(canvas);
  return canvas;
};
Object.assign(document, { createElement: createCanvas });

const { NEW_LAYER } = await import("@/stores/editor-store/page-layers");
const { exportAnimatedPages } = await import("@/lib/export-animated");

const FPS = 10;
const SECONDS = 30;
const FILE = "/out/Long.gif";
const size = { width: 4, height: 2 };

const exportLongGif = (signal: AbortSignal) =>
  exportAnimatedPages({
    dims: size,
    format: "gif",
    fps: FPS,
    name: "Long",
    pageIndices: [0],
    pages: [
      {
        layers: [
          {
            ...NEW_LAYER,
            id: "moving",
            type: "animated-image" as const,
            name: "Emoji",
            frames: [sourceImage(4, 2), sourceImage(2, 2)],
            delays: [SECONDS * 500, SECONDS * 500],
            currentFrame: 0,
            width: 4,
            height: 2,
            cornerRadius: 0,
          },
        ],
      },
    ],
    signal,
    sourceSize: size,
    watermark: false,
  });

/** The delays of the frames in a GIF, in hundredths of a second. */
const delaysOf = (gif: Uint8Array): number[] => {
  const delays: number[] = [];
  for (let i = 0; i + 5 < gif.length; i++) {
    // A graphic control block: 21 F9 04, flags, delay (low byte first)
    if (gif[i] === 0x21 && gif[i + 1] === 0xf9 && gif[i + 2] === 4) {
      delays.push(gif[i + 4] + gif[i + 5] * 256);
    }
  }
  return delays;
};

beforeEach(() => {
  canvases.length = 0;
  mostHeld = 0;
  encoded = 0;
  onEncode = () => undefined;
  fake.files.clear();
  fake.dirs.add("/out");
  fake.commands.set("plugin:dialog|save", () => FILE);
});

describe("a 30 second animation as GIF", () => {
  test("has every frame, with a few canvases in memory at most", async () => {
    expect(await exportLongGif(new AbortController().signal)).toBe(true);
    const delays = delaysOf(fake.files.get(FILE) ?? new Uint8Array());
    expect(delays).toHaveLength(SECONDS * FPS);
    expect(delays.reduce((sum, delay) => sum + delay, 0)).toBe(SECONDS * 100);
    // Before, all 300 frames were there when the first one was encoded
    expect(mostHeld).toBeLessThan(5);
  });

  test("Cancel works between two frames and writes no file", async () => {
    const stop = new AbortController();
    onEncode = (count) => {
      if (count === 3) {
        // As a click: it only arrives when the export lets the window react
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => {
          port1.close();
          stop.abort();
        };
        port2.postMessage(null);
      }
    };
    expect(await exportLongGif(stop.signal)).toBe(false);
    expect(encoded).toBeLessThan(SECONDS * FPS);
    expect(fake.files.has(FILE)).toBe(false);
  });
});
