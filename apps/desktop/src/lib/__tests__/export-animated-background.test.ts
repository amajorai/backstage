// A moving design without a background: GIF and MP4 have no transparency, so
// its empty parts must be white, as in a JPEG, and not black.
import { afterAll, expect, test } from "bun:test";
import { FakeCanvas } from "@/lib/__tests__/fake-canvas";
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
const canvases: FakeCanvas[] = [];
Object.assign(document, {
  createElement: () => {
    const canvas = new FakeCanvas(1, 1);
    canvases.push(canvas);
    return canvas;
  },
});

const { NEW_LAYER } = await import("@/stores/editor-store/page-layers");
const { exportAnimatedPages } = await import("@/lib/export-animated");

test("every frame is white under the whole picture", async () => {
  fake.dirs.add("/out");
  fake.commands.set("plugin:dialog|save", () => "/out/Moving.gif");
  const moving = {
    ...NEW_LAYER,
    id: "moving",
    type: "animated-image" as const,
    name: "Emoji",
    frames: [sourceImage(4, 2), sourceImage(2, 2)],
    delays: [100, 100],
    currentFrame: 0,
    width: 2,
    height: 2,
    cornerRadius: 0,
  };
  const written = await exportAnimatedPages({
    // Twice the size of the design: the white must cover all of the file
    dims: { width: 8, height: 4 },
    format: "gif",
    fps: 10,
    name: "Moving",
    pageIndices: [0],
    pages: [{ layers: [moving] }],
    signal: new AbortController().signal,
    sourceSize: { width: 4, height: 2 },
    watermark: false,
  });
  expect(written).toBe(true);
  const white = canvases
    .flatMap((canvas) => canvas.ctx.ops("fillRect"))
    .filter(({ state }) => state.composite === "destination-over");
  expect(
    white.map(({ args, state }) => [args, state.fillStyle, state.transform])
  ).toEqual([
    [[0, 0, 8, 4], "#ffffff", [1, 0, 0, 1, 0, 0]],
    [[0, 0, 8, 4], "#ffffff", [1, 0, 0, 1, 0, 0]],
  ]);
});
