import { describe, expect, test } from "bun:test";
import {
  CHECKERBOARD_STYLE,
  PREVIEW_MAX_SIDE,
  previewSize,
  renderTransparentPreview,
} from "@/lib/export-preview";
import type { ShapeLayer } from "@/stores/use-editor-store";
import { FakeCanvas } from "./fake-canvas";

const rect = (over: Partial<ShapeLayer>): ShapeLayer => ({
  id: "r",
  name: "Card",
  visible: true,
  locked: false,
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
  type: "shape",
  shapeType: "rect",
  width: 50,
  height: 50,
  fill: "#ff0000",
  stroke: "",
  strokeWidth: 0,
  cornerRadius: 0,
  ...over,
});

describe("Export dialog transparent preview", () => {
  test("the preview is the design scaled down to fit, never up", () => {
    expect(previewSize({ width: 1920, height: 1080 })).toEqual({
      width: PREVIEW_MAX_SIDE,
      height: 540,
    });
    expect(previewSize({ width: 1080, height: 1920 })).toEqual({
      width: 540,
      height: PREVIEW_MAX_SIDE,
    });
    expect(previewSize({ width: 400, height: 300 })).toEqual({
      width: 400,
      height: 300,
    });
  });

  test("it draws the page without its Background rect, at the preview size", async () => {
    const canvases: FakeCanvas[] = [];
    const url = await renderTransparentPreview(
      [
        rect({
          id: "bg",
          name: "Background",
          fill: "#1e3a8a",
          width: 1920,
          height: 1080,
        }),
        rect({ id: "card", x: 960, y: 540, fill: "#f97316" }),
      ],
      { width: 1920, height: 1080 },
      {
        createCanvas: (w, h) => {
          const c = new FakeCanvas(w, h);
          canvases.push(c);
          return c.asElement();
        },
        renderOptions: { loadFonts: () => Promise.resolve() },
      }
    );
    const page = canvases[0];
    expect([page.width, page.height]).toEqual([960, 540]);
    expect(url).toBe("data:image/png;fake,960x540");
    const fills = page.ctx.ops("fill").map((call) => call.state.fillStyle);
    expect(fills).toEqual(["#f97316"]);
    // No white or other matte under the page: the corners stay clear
    expect(page.ctx.ops("fillRect")).toEqual([]);
  });

  test("the checkerboard uses the theme colours, so it fits dark and light", () => {
    expect(CHECKERBOARD_STYLE.backgroundColor).toBe("var(--background)");
    expect(CHECKERBOARD_STYLE.backgroundImage).toContain("var(--muted)");
  });
});
