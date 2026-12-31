// Cancel while the upscaler works: the export stops at once, its message goes
// away, and no next step starts.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { FakeCanvas } from "@/lib/__tests__/fake-canvas";
import { installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";

// The toast library adds its CSS when it loads if a document exists, so it
// loads before the browser fakes. Its messages are not shown here.
const { toast } = await import("@yusufceng1z/ding-react");
const { dismiss, error, loading, success } = toast;
/** The text of the message on screen, null when there is none. */
let message: string | null = null;
const show = (title: string) => {
  message = title;
  return "toast-1";
};
Object.assign(toast, {
  dismiss: () => {
    message = null;
  },
  error: show,
  loading: show,
  success: show,
});
afterAll(() => {
  Object.assign(toast, { dismiss, error, loading, success });
});

installFakeBrowser();
const fake = await installFakeTauri();
Object.assign(document, { createElement: () => new FakeCanvas(1, 1) });

const { exportPages } = await import("@/lib/export-pages");

const FILE = "/out/Big.png";
const size = { width: 4, height: 2 };

const exportBig = (signal: AbortSignal) =>
  exportPages({
    dims: size,
    format: "png",
    layersOf: () => [],
    name: "Big",
    pageIndices: [0],
    pages: [{ layers: [] }],
    pixelRatio: 1,
    quality: 0.9,
    signal,
    sourceSize: size,
    transparentBackground: false,
    upscale: { model: "realesrgan-x4plus", scale: 2 },
    watermark: false,
  });
const called = (command: string) =>
  fake.calls.some((call) => call.command === command);

beforeEach(() => {
  fake.reset();
  fake.dirs.add("/out");
  fake.commands.set("plugin:dialog|save", () => FILE);
  message = null;
});

test("Cancel does not wait for the upscaler", async () => {
  const stop = new AbortController();
  fake.commands.set("upscaler_status", () => ({ available: true, path: "" }));
  let shown: string | null = null;
  fake.commands.set("upscale_image", () => {
    shown = message;
    // As a click: after the upscaler started
    queueMicrotask(() => stop.abort());
    // It never ends
    return new Promise(() => undefined);
  });
  expect(await exportBig(stop.signal)).toBe(false);
  expect(called("upscale_image")).toBe(true);
  expect(String(shown)).toBe("Upscaling 2×…");
  expect(message).toBeNull();
  expect(fake.files.has(FILE)).toBe(false);
});

test("after Cancel the upscaler is not downloaded or started", async () => {
  const stop = new AbortController();
  fake.commands.set("upscaler_status", () => {
    stop.abort();
    return { available: false, path: "" };
  });
  fake.commands.set("download_upscaler", () => null);
  fake.commands.set("upscale_image", () => {
    throw new Error("Started after Cancel");
  });
  expect(await exportBig(stop.signal)).toBe(false);
  expect(message).toBeNull();
  expect(called("download_upscaler")).toBe(false);
  expect(called("upscale_image")).toBe(false);
});
