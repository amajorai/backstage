import { describe, expect, test } from "bun:test";
import {
  currentPageScopeLabel,
  effectiveLayerScope,
  formatPageSelection,
  getOutputSize,
  getResolutionPresets,
  layerScopePage,
  parsePageRange,
  selectLayers,
  selectPageIndices,
  supportsPixelRatio,
  supportsTransparency,
  wantsTransparentBackground,
} from "@/lib/export-options";
import { renderPageForExport } from "@/lib/export-render";
import type { Layer, ShapeLayer } from "@/stores/use-editor-store";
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

const page = (): Layer[] => [
  rect({
    id: "bg",
    name: "Background",
    fill: "#ffffff",
    width: 400,
    height: 300,
  }),
  rect({ id: "card", x: 40, y: 30 }),
];

const canvases: FakeCanvas[] = [];
const createCanvas = (w: number, h: number) => {
  const c = new FakeCanvas(w, h);
  canvases.push(c);
  return c.asElement();
};

const renderOptions = { loadFonts: () => Promise.resolve() };

const exportPage = async (
  format: "png" | "jpeg" | "webp" | "pdf",
  pixelRatio: number,
  transparentBackground: boolean
): Promise<FakeCanvas> => {
  const canvas = (await renderPageForExport({
    layers: page(),
    sourceSize: { width: 400, height: 300 },
    outputSize: getOutputSize({ width: 400, height: 300 }, pixelRatio),
    format,
    transparentBackground,
    createCanvas,
    renderOptions,
  })) as unknown as FakeCanvas;
  return canvas;
};

describe("pixel ratio 1x / 2x / 3x", () => {
  test("the output size is the resolution times the ratio", () => {
    expect(getOutputSize({ width: 1080, height: 1350 }, 3)).toEqual({
      width: 3240,
      height: 4050,
    });
    expect(getOutputSize({ width: 333, height: 1 }, 1.5)).toEqual({
      width: 500,
      height: 2,
    });
  });

  test("a 3x export draws the page scaled 3x into a 3x canvas", async () => {
    const canvas = await exportPage("png", 3, false);
    expect([canvas.width, canvas.height]).toEqual([1200, 900]);
    const card = canvas.ctx.ops("rect")[1];
    expect(card.state.transform).toEqual([3, 0, 0, 3, 120, 90]);
  });

  test("applies to raster formats and PDF, not to SVG or video", () => {
    expect(supportsPixelRatio("png")).toBe(true);
    expect(supportsPixelRatio("pdf")).toBe(true);
    expect(supportsPixelRatio("svg")).toBe(false);
    expect(supportsPixelRatio("gif")).toBe(false);
  });
});

describe("transparent background (B38)", () => {
  test("only PNG, WebP and SVG can be transparent", () => {
    expect(supportsTransparency("png")).toBe(true);
    expect(supportsTransparency("webp")).toBe(true);
    expect(supportsTransparency("svg")).toBe(true);
    expect(supportsTransparency("jpeg")).toBe(false);
    expect(supportsTransparency("pdf")).toBe(false);
    expect(wantsTransparentBackground("jpeg", true)).toBe(false);
    expect(wantsTransparentBackground("webp", true)).toBe(true);
    expect(wantsTransparentBackground("webp", false)).toBe(false);
  });

  test("a transparent PNG leaves out the Background rect and paints no matte", async () => {
    const canvas = await exportPage("png", 1, true);
    expect(canvas.ctx.ops("rect").map((c) => c.args)).toEqual([[0, 0, 50, 50]]);
    expect(canvas.ctx.ops("fillRect")).toHaveLength(0);
  });

  test("JPEG ignores the toggle, keeps the background and gets a white matte", async () => {
    const canvas = await exportPage("jpeg", 2, true);
    expect(canvas.ctx.ops("rect")).toHaveLength(2);
    const [matte] = canvas.ctx.ops("fillRect");
    expect(matte.args).toEqual([0, 0, 800, 600]);
    expect(matte.state.fillStyle).toBe("#ffffff");
    expect(matte.state.composite).toBe("destination-over");
    expect(matte.state.transform).toEqual([1, 0, 0, 1, 0, 0]);
  });

  test("PDF pages are matted too (they are embedded as JPEG)", async () => {
    const canvas = await exportPage("pdf", 1, false);
    expect(canvas.ctx.ops("fillRect")).toHaveLength(1);
  });
});

describe("resolution presets and page ranges (moved out of the dialog)", () => {
  test("presets follow the canvas aspect ratio", () => {
    const square = getResolutionPresets(1000, 1000).map((p) => p.value);
    expect(square).toEqual([
      "original",
      "2048x2048",
      "1080x1080",
      "720x720",
      "480x480",
      "custom",
    ]);
    expect(getResolutionPresets(1000, 300).map((p) => p.value)).toEqual([
      "original",
      "custom",
    ]);
    expect(getResolutionPresets(1920, 1080)[1].label).toBe("3840 × 2160 (4K)");
  });

  test("page ranges are clamped, merged and sorted", () => {
    expect(parsePageRange("5-3, 1, 9, x, 2-2", 6)).toEqual([0, 1, 2, 3, 4]);
    expect(parsePageRange("0, 7", 6)).toEqual([]);
    expect(formatPageSelection([0, 2, 4])).toBe("1, 3, 5");
  });
});

describe("page and layer scope", () => {
  test("current is the page open in the editor, clamped; all and custom keep page order", () => {
    expect(selectPageIndices("current", 5, 2, [])).toEqual([2]);
    expect(selectPageIndices("current", 2, 7, [])).toEqual([1]);
    expect(selectPageIndices("all", 3, 0, [])).toEqual([0, 1, 2]);
    expect(selectPageIndices("custom", 4, 0, [1, 3, 9])).toEqual([1, 3]);
    expect(selectPageIndices("all", 0, 0, [])).toEqual([]);
  });

  test("single, picked or all layers", () => {
    const layers = ["bg", "photo", "title"].map((id) => rect({ id }));
    const [bg, , title] = layers;
    expect(selectLayers(layers, "composite", 0, new Set())).toEqual(layers);
    expect(selectLayers(layers, "single", 2, new Set())).toEqual([title]);
    expect(selectLayers(layers, "single", 5, new Set())).toEqual([]);
    expect(selectLayers(layers, "select", 0, new Set([2, 0]))).toEqual([
      bg,
      title,
    ]);
  });
  test("Layer Export applies to the one page an export covers", () => {
    // Three pages: the layer list of page 1 says nothing about pages 2 and 3
    expect(layerScopePage(selectPageIndices("all", 3, 0, []))).toBeNull();
    expect(layerScopePage(selectPageIndices("current", 3, 2, []))).toBe(2);
    expect(layerScopePage(selectPageIndices("custom", 3, 0, [1]))).toBe(1);
    expect(
      layerScopePage(selectPageIndices("custom", 3, 0, [0, 2]))
    ).toBeNull();
    expect(layerScopePage([])).toBeNull();
  });

  test("several pages export every layer whatever was picked before", () => {
    expect(effectiveLayerScope("single", null)).toBe("composite");
    expect(effectiveLayerScope("select", null)).toBe("composite");
    expect(effectiveLayerScope("single", 1)).toBe("single");
    expect(effectiveLayerScope("composite", 0)).toBe("composite");
  });

  test("the current page scope reads as a phrase: cover for page 1, else its number", () => {
    expect(currentPageScopeLabel(0)).toBe("Current page (cover)");
    expect(currentPageScopeLabel(2)).toBe("Current page (3)");
  });
});
