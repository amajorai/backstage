import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { exportPagesToPdf, exportPageToSvg } from "@/lib/export-documents";
import { renderPageForExport } from "@/lib/export-render";
import {
  drawWatermark,
  WATERMARK_TEXT,
  watermarkFontSize,
  watermarkLayout,
  watermarkSvg,
  watermarkSvgMarkup,
} from "@/lib/watermark";
import { MARK_FULL, MARK_SMALL, markSegments } from "@/lib/watermark-mark";
import type { ShapeLayer } from "@/stores/use-editor-store";
import { FakeCanvas } from "./fake-canvas";

const background = (width: number, height: number): ShapeLayer => ({
  id: "bg",
  name: "Background",
  visible: true,
  locked: true,
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
  type: "shape",
  shapeType: "rect",
  width,
  height,
  fill: "#1e3a8a",
  stroke: "",
  strokeWidth: 0,
  cornerRadius: 0,
});

const badgeTexts = (canvas: FakeCanvas): unknown[] =>
  canvas.ctx
    .ops("fillText")
    .map((call) => call.args[0])
    .filter((text) => text === WATERMARK_TEXT);

const render = (watermark: boolean, canvases: FakeCanvas[]) =>
  renderPageForExport({
    layers: [background(1920, 1080)],
    sourceSize: { width: 1920, height: 1080 },
    outputSize: { width: 3840, height: 2160 },
    format: "png",
    transparentBackground: false,
    watermark,
    createCanvas: (w, h) => {
      const c = new FakeCanvas(w, h);
      canvases.push(c);
      return c.asElement();
    },
    renderOptions: { loadFonts: () => Promise.resolve() },
  });

describe("watermark layout", () => {
  test("the badge sits inside the bottom-right corner of any size", () => {
    for (const [w, h] of [
      [1920, 1080],
      [1080, 1920],
      [320, 180],
      [8000, 8000],
    ]) {
      const l = watermarkLayout(w, h);
      expect(l.x).toBeGreaterThan(w / 2);
      expect(l.y).toBeGreaterThan(h / 2);
      expect(l.x + l.width).toBeLessThan(w);
      expect(l.y + l.height).toBeLessThan(h);
    }
  });

  test("it scales with the shorter side and stays legible", () => {
    expect(watermarkFontSize(1920, 1080)).toBe(28);
    expect(watermarkFontSize(3840, 2160)).toBe(56);
    expect(watermarkFontSize(100, 60)).toBe(9);
    expect(watermarkFontSize(20_000, 20_000)).toBe(72);
  });

  test("it draws at full canvas size whatever the transform", () => {
    const canvas = new FakeCanvas(1920, 1080);
    canvas.ctx.scale(0.25, 0.25);
    drawWatermark(canvas.ctx as unknown as CanvasRenderingContext2D);
    const [text] = canvas.ctx.ops("fillText");
    expect(text.args[0]).toBe(WATERMARK_TEXT);
    expect(text.state.transform).toEqual([1, 0, 0, 1, 0, 0]);
    expect(text.state.alpha).toBe(1);
    // The caller's transform is back after drawing
    expect(canvas.ctx.getTransform().a).toBe(0.25);
  });
});

describe("watermark logo", () => {
  test("the badge uses the same two cuts as the app's logo", () => {
    const source = readFileSync(
      new URL("../../components/backstage-mark.tsx", import.meta.url),
      "utf8"
    );
    expect(source).toContain(`"${MARK_FULL.d}"`);
    expect(source).toContain(`"${MARK_SMALL.d}"`);
  });

  test("the path becomes the curtain and the round dot", () => {
    const segments = markSegments(MARK_FULL.d);
    expect(segments.filter((s) => s.kind === "close")).toHaveLength(2);
    const arcs = segments.filter((s) => s.kind === "arc");
    // Curtain: two top corners, two fillets, the bite, one foot corner. Dot: two halves.
    expect(arcs).toHaveLength(8);
    for (const half of arcs.slice(-2)) {
      expect(half.cx).toBeCloseTo(299, 6);
      expect(half.cy).toBeCloseTo(316, 6);
      expect(half.r).toBe(112);
    }
    // Every arc starts where the pen is, so no stray line joins the pieces
    const top = arcs[0];
    expect(top.cx + top.r * Math.cos(top.start)).toBeCloseTo(101, 6);
    expect(top.cy + top.r * Math.sin(top.start)).toBeCloseTo(146, 6);
    expect(() => markSegments("M0 0C1 1 2 2 3 3")).toThrow();
  });

  test("the logo is drawn in the pill, left of the words, in their colour", () => {
    for (const [w, h] of [
      [1920, 1080],
      [640, 360],
    ]) {
      const canvas = new FakeCanvas(w, h);
      drawWatermark(canvas.ctx as unknown as CanvasRenderingContext2D);
      const l = watermarkLayout(w, h, (font) => {
        canvas.ctx.font = font;
        return canvas.ctx.measureText(WATERMARK_TEXT).width;
      });
      // 1920 x 1080 gets the full cut, 640 x 360 the small one
      expect(l.mark).toBe(h === 1080 ? MARK_FULL : MARK_SMALL);
      expect(l.markX).toBeGreaterThan(l.x);
      expect(l.markY).toBeGreaterThan(l.y);
      expect(l.markY + l.markHeight).toBeLessThan(l.y + l.height);
      expect(l.markX + l.markWidth).toBeLessThan(l.textX);
      const [text] = canvas.ctx.ops("fillText");
      const fills = canvas.ctx.ops("fill");
      // The pill, then the logo
      expect(fills).toHaveLength(2);
      expect(fills[1].state.fillStyle).toBe(text.state.fillStyle);
      const arcs = canvas.ctx.ops("ellipse");
      expect(arcs).toHaveLength(8);
      for (const arc of arcs) {
        const [cx, cy, r] = arc.args as number[];
        expect(arc.state.transform).toEqual([1, 0, 0, 1, 0, 0]);
        expect(r).toBeGreaterThan(0);
        expect(cy).toBeGreaterThan(l.y);
        expect(cy).toBeLessThan(l.y + l.height);
        expect(cx).toBeLessThan(l.textX);
      }
    }
  });

  test("the SVG badge carries the logo as a path", () => {
    const markup = watermarkSvgMarkup(1200, 630);
    expect(markup).toContain(`<path d="${MARK_SMALL.d}" transform="translate(`);
    expect(markup).not.toContain("<circle");
  });
});

describe("watermarked exports", () => {
  test("a free PNG export has the badge on top, a licensed one has none", async () => {
    const free: FakeCanvas[] = [];
    await render(true, free);
    expect(badgeTexts(free[0])).toHaveLength(1);
    // Drawn last, above the design
    expect(free[0].ctx.calls.at(-1)?.op).toBe("fillText");

    const licensed: FakeCanvas[] = [];
    await render(false, licensed);
    expect(badgeTexts(licensed[0])).toHaveLength(0);
  });

  test("every page of a free PDF carries the badge", async () => {
    const canvases: FakeCanvas[] = [];
    await exportPagesToPdf({
      pages: [[background(800, 600)], [background(800, 600)]],
      sourceSize: { width: 800, height: 600 },
      outputSize: { width: 800, height: 600 },
      quality: 0.9,
      watermark: true,
      createCanvas: (w, h) => {
        const c = new FakeCanvas(w, h);
        canvases.push(c);
        return c.asElement();
      },
      renderOptions: { loadFonts: () => Promise.resolve() },
      encodeJpeg: () => Promise.resolve(new Uint8Array([0xff, 0xd8, 0xff])),
    });
    const pages = canvases.filter((c) => c.width === 800);
    expect(pages).toHaveLength(2);
    for (const page of pages) {
      expect(badgeTexts(page)).toHaveLength(1);
    }
  });

  test("a free SVG ends with the badge group, a licensed one has none", async () => {
    const options = {
      layers: [background(1200, 630)],
      size: { width: 1200, height: 630 },
      transparentBackground: false,
      createCanvas: (w: number, h: number) => new FakeCanvas(w, h).asElement(),
      loadFonts: () => Promise.resolve(),
    };
    const free = await exportPageToSvg({ ...options, watermark: true });
    expect(free).toContain(`>${WATERMARK_TEXT}</text></g></svg>`);
    expect(free.match(/data-backstage-watermark/g)).toHaveLength(1);

    const licensed = await exportPageToSvg({ ...options, watermark: false });
    expect(licensed).not.toContain(WATERMARK_TEXT);
  });

  test("watermarkSvg leaves text without a closing tag alone", () => {
    expect(watermarkSvg("not svg", 10, 10)).toBe("not svg");
  });
});
