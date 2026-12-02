/**
 * The exporter (lib/canvas-renderer.ts) must draw what the editor canvas
 * (components/editor/layer-renderers.tsx, Konva) shows. Each test pins one
 * mismatch from the image bug list (B30, B34, B35, B36, B38, B40) with a fake
 * 2D context that records the draw calls and keeps real pixels.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { Brighten } from "konva/lib/filters/Brighten";
import { Contrast } from "konva/lib/filters/Contrast";
import { Grayscale } from "konva/lib/filters/Grayscale";
import { HSL } from "konva/lib/filters/HSL";
import type { FilterFunction, Node } from "konva/lib/Node";
import { renderLayersToCanvas } from "@/lib/canvas-renderer";
import { createAdjustmentFilter } from "@/lib/image-adjustments";
import {
  DEFAULT_ADJUSTMENTS,
  type ImageLayer,
  type Layer,
  type LayerAdjustments,
  type ShapeLayer,
  type TextLayer,
} from "@/stores/use-editor-store";
import { FakeCanvas, installFakeDom, patternPixels } from "./fake-canvas";

const base = {
  name: "Layer",
  visible: true,
  locked: false,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
};

const shape = (over: Partial<ShapeLayer>): ShapeLayer => ({
  ...base,
  id: "shape",
  type: "shape",
  shapeType: "rect",
  x: 0,
  y: 0,
  width: 100,
  height: 80,
  fill: "#ff0000",
  stroke: "",
  strokeWidth: 0,
  cornerRadius: 0,
  ...over,
});

const text = (over: Partial<TextLayer>): TextLayer => ({
  ...base,
  id: "text",
  type: "text",
  x: 10,
  y: 20,
  text: "Hello",
  width: 200,
  fontSize: 20,
  fontFamily: "Inter",
  fontStyle: "normal",
  fill: "#111111",
  stroke: "",
  strokeWidth: 0,
  shadowColor: "#000000",
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  ...over,
});

const image = (over: Partial<ImageLayer>): ImageLayer => ({
  ...base,
  id: "image",
  type: "image",
  x: 0,
  y: 0,
  dataUrl: "img:pattern",
  width: 4,
  height: 4,
  cornerRadius: 0,
  ...over,
});

/** Fonts count as loaded at once. */
const noFonts = (): Promise<void> => Promise.resolve();

let restoreDom: (() => void) | null = null;
afterEach(() => {
  restoreDom?.();
  restoreDom = null;
});

/** Render on a fake canvas of size (w*scale, h*scale) with the context scaled. */
const render = async (
  layers: Layer[],
  w: number,
  h: number,
  scale = 1,
  options: Parameters<typeof renderLayersToCanvas>[4] = { loadFonts: noFonts }
): Promise<FakeCanvas> => {
  const canvas = new FakeCanvas(w * scale, h * scale);
  canvas.ctx.scale(scale, scale);
  await renderLayersToCanvas(layers, w, h, canvas.asElement(), options);
  return canvas;
};

describe("B30 ellipse, polygon and star sit where Konva centres them", () => {
  test("an ellipse is centred on the layer x/y (Konva Ellipse x, y, radiusX = w/2)", async () => {
    const canvas = await render(
      [shape({ shapeType: "ellipse", x: 300, y: 200, width: 120, height: 60 })],
      800,
      600
    );
    const [call] = canvas.ctx.ops("ellipse");
    expect(call.args.slice(0, 4)).toEqual([0, 0, 60, 30]);
    expect(call.state.transform).toEqual([1, 0, 0, 1, 300, 200]);
  });

  test("a hexagon starts at the top vertex around x/y with radius min(w, h) / 2", async () => {
    const canvas = await render(
      [
        shape({
          shapeType: "polygon",
          sides: 6,
          x: 50,
          y: 70,
          width: 100,
          height: 80,
        }),
      ],
      400,
      400
    );
    const [first] = canvas.ctx.ops("moveTo");
    expect(first.args[0]).toBeCloseTo(0, 9);
    expect(first.args[1]).toBeCloseTo(-40, 9);
    expect(first.state.transform).toEqual([1, 0, 0, 1, 50, 70]);
    expect(canvas.ctx.ops("lineTo")).toHaveLength(5);
  });

  test("a star alternates outer and inner radius around x/y", async () => {
    const canvas = await render(
      [
        shape({
          shapeType: "star",
          starPoints: 5,
          innerRadiusRatio: 0.4,
          x: 0,
          y: 0,
          width: 100,
          height: 100,
        }),
      ],
      200,
      200
    );
    const points = [
      ...canvas.ctx.ops("moveTo"),
      ...canvas.ctx.ops("lineTo"),
    ].map((c) => Math.hypot(Number(c.args[0]), Number(c.args[1])));
    expect(points).toHaveLength(10);
    for (const [i, r] of points.entries()) {
      expect(r).toBeCloseTo(i % 2 === 0 ? 50 : 20, 9);
    }
  });
});

describe("B40 / B32 image shadow and glow", () => {
  const images = new Map([
    ["img:pattern", { width: 4, height: 4, pixels: patternPixels(4, 4) }],
  ]);

  test("the image is drawn with its shadow, scaled to the output like Konva", async () => {
    restoreDom = installFakeDom(images);
    const canvas = await render(
      [
        image({
          shadowColor: "rgba(0,0,0,0.5)",
          shadowBlur: 10,
          shadowOffsetX: 4,
          shadowOffsetY: 6,
        }),
      ],
      4,
      4,
      2
    );
    const draws = canvas.ctx.ops("drawImage");
    expect(draws).toHaveLength(1);
    expect(draws[0].state.shadowColor).toBe("rgba(0,0,0,0.5)");
    expect(draws[0].state.shadowBlur).toBe(20);
    expect(draws[0].state.shadowOffsetX).toBe(8);
    expect(draws[0].state.shadowOffsetY).toBe(12);
  });

  test("glow overrides the shadow: no offset, glow size as blur, layer scale applied", async () => {
    restoreDom = installFakeDom(images);
    const canvas = await render(
      [
        image({
          scaleX: 0.5,
          scaleY: 2,
          shadowColor: "#000000",
          shadowBlur: 10,
          shadowOffsetX: 4,
          shadowOffsetY: 6,
          glowColor: "#00ffcc",
          glowSize: 15,
        }),
      ],
      4,
      4
    );
    const [draw] = canvas.ctx.ops("drawImage");
    expect(draw.state.shadowColor).toBe("#00ffcc");
    // Konva: blur * min(|scaleX|, |scaleY|)
    expect(draw.state.shadowBlur).toBe(7.5);
    expect(draw.state.shadowOffsetX).toBe(0);
    expect(draw.state.shadowOffsetY).toBe(0);
  });
});

describe("B35 adjustments: export pixels equal the canvas pixels", () => {
  const konvaNode = (adj: LayerAdjustments) =>
    ({
      brightness: () => adj.brightness / 100,
      contrast: () => adj.contrast,
      hue: () => adj.hue,
      saturation: () => adj.saturation / 100,
      luminance: () => 0,
    }) as unknown as Node;

  test("colour adjustments match the Konva filters the canvas used", async () => {
    const source = patternPixels(4, 4);
    restoreDom = installFakeDom(
      new Map([["img:pattern", { width: 4, height: 4, pixels: source }]])
    );
    const adj: LayerAdjustments = {
      ...DEFAULT_ADJUSTMENTS,
      brightness: 12,
      contrast: 20,
      hue: 40,
      saturation: 30,
      grayscale: true,
    };
    const canvas = await render([image({ adjustments: adj })], 4, 4);

    const expected = {
      data: new Uint8ClampedArray(source),
      width: 4,
      height: 4,
    } as unknown as ImageData;
    const node = konvaNode(adj);
    // Konva types its built-in filters as Filter (function or name)
    const filters = [Brighten, Contrast, HSL, Grayscale] as FilterFunction[];
    for (const filter of filters) {
      filter.call(node, expected);
    }
    expect([...canvas.pixels]).toEqual([...expected.data]);
  });

  test("blur and sharpen at 2x export equal the canvas filter at pixel ratio 2", async () => {
    const source = patternPixels(8, 8);
    restoreDom = installFakeDom(
      new Map([["img:pattern", { width: 8, height: 8, pixels: source }]])
    );
    const adj: LayerAdjustments = {
      ...DEFAULT_ADJUSTMENTS,
      blur: 2,
      sharpen: 0.5,
    };
    const canvas = await render([image({ adjustments: adj })], 4, 4, 2);

    const onCanvas = {
      data: new Uint8ClampedArray(source),
      width: 8,
      height: 8,
    };
    createAdjustmentFilter(adj, 2)(onCanvas);
    expect([...canvas.pixels]).toEqual([...onCanvas.data]);
    expect(canvas.ctx.calls.every((c) => c.state.filter === "none")).toBe(true);
  });
});

describe("B35 export processes pixels at the canvas density", () => {
  test("a 1x export of a photo with twice the box's pixels composites at 2x, like the canvas", async () => {
    restoreDom = installFakeDom(
      new Map([
        ["img:pattern", { width: 8, height: 8, pixels: patternPixels(8, 8) }],
      ])
    );
    const sizes: number[][] = [];
    const canvas = new FakeCanvas(4, 4);
    await renderLayersToCanvas(
      [image({ adjustments: { ...DEFAULT_ADJUSTMENTS, sharpen: 1 } })],
      4,
      4,
      canvas.asElement(),
      {
        loadFonts: noFonts,
        createCanvas: (w, h) => {
          sizes.push([w, h]);
          return new FakeCanvas(w, h).asElement();
        },
      }
    );
    expect(sizes).toEqual([[8, 8]]);
  });
});

describe("B36 export waits for fonts", () => {
  test("no text is measured or drawn before the fonts have loaded", async () => {
    const releases: (() => void)[] = [];
    const requested: string[][] = [];
    const loadFonts = (fonts: string[]) => {
      requested.push(fonts);
      return new Promise<void>((resolve) => {
        releases.push(resolve);
      });
    };
    const canvas = new FakeCanvas(400, 200);
    const done = renderLayersToCanvas(
      [
        text({
          fontFamily: "Playfair Display",
          fontStyle: "bold",
          fontSize: 40,
        }),
        text({ id: "t2", fontFamily: "Inter", text: "  " }),
        text({ id: "t3", fontFamily: "Lobster", visible: false }),
      ],
      400,
      200,
      canvas.asElement(),
      { loadFonts }
    );
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
    }
    expect(requested).toEqual([['bold normal 40px "Playfair Display"']]);
    expect(canvas.ctx.ops("fillText")).toHaveLength(0);
    for (const release of releases) {
      release();
    }
    await done;
    // The blank text still draws (as Konva does), it just needs no font load
    const fills = canvas.ctx.ops("fillText");
    expect(fills[0].args[0]).toBe("Hello");
    expect(fills[0].state.font).toBe('bold normal 40px "Playfair Display"');
  });

  test("by default the fonts go through document.fonts.load", async () => {
    const loads: string[] = [];
    restoreDom = installFakeDom(new Map(), loads);
    const canvas = new FakeCanvas(100, 100);
    await renderLayersToCanvas(
      [text({ fontFamily: "Open Sans", fontStyle: "italic", fontSize: 18 })],
      100,
      100,
      canvas.asElement()
    );
    expect(loads).toEqual(['italic normal 18px "Open Sans"']);
  });
});

describe("B34 text shadow follows the output resolution", () => {
  test("a hard shadow at 2x is twice as far and twice as soft, like Konva", async () => {
    const canvas = await render(
      [
        text({
          shadowColor: "#ff0000",
          shadowBlur: 6,
          shadowOffsetX: 3,
          shadowOffsetY: -4,
        }),
      ],
      300,
      100,
      2
    );
    const [fill] = canvas.ctx.ops("fillText");
    expect(fill.state.shadowColor).toBe("#ff0000");
    expect(fill.state.shadowBlur).toBe(12);
    expect(fill.state.shadowOffsetX).toBe(6);
    expect(fill.state.shadowOffsetY).toBe(-8);
  });
});

describe("B38 transparent background", () => {
  const page = (): Layer[] => [
    shape({
      id: "bg",
      name: "Background",
      fill: "#ffffff",
      width: 300,
      height: 200,
    }),
    shape({
      id: "dot",
      shapeType: "ellipse",
      x: 150,
      y: 100,
      width: 40,
      height: 40,
    }),
  ];

  test("the page Background rect is left out when the background is transparent", async () => {
    const canvas = await render(page(), 300, 200, 1, {
      loadFonts: noFonts,
      transparentBackground: true,
    });
    expect(canvas.ctx.ops("rect")).toHaveLength(0);
    expect(canvas.ctx.ops("ellipse")).toHaveLength(1);
  });

  test("it is drawn otherwise", async () => {
    const canvas = await render(page(), 300, 200);
    const [rect] = canvas.ctx.ops("rect");
    expect(rect.args).toEqual([0, 0, 300, 200]);
  });
});
