import { describe, expect, test } from "bun:test";
import {
  CANVAS_COMPOSITE_MAX_SIDE,
  canvasCompositeDensity,
  composeImageLayer,
  getImageDrawRect,
  getImageShadow,
  imageLayerNeedsComposite,
  toDeviceShadow,
} from "@/lib/image-layer-composite";
import { DEFAULT_ADJUSTMENTS } from "@/stores/use-editor-store";
import { FakeCanvas, fakeImage, patternPixels } from "./fake-canvas";

const createCanvas = (w: number, h: number) => new FakeCanvas(w, h).asElement();

describe("getImageDrawRect (fill mode, same maths as the canvas)", () => {
  test("stretch fills the box with the whole bitmap", () => {
    expect(getImageDrawRect({ width: 200, height: 100 }, 400, 400)).toEqual({
      sx: 0,
      sy: 0,
      sw: 400,
      sh: 400,
      dx: 0,
      dy: 0,
      dw: 200,
      dh: 100,
    });
  });

  test("fill crops the centre of the bitmap to the box aspect", () => {
    const r = getImageDrawRect(
      { width: 200, height: 100, fillMode: "fill" },
      400,
      400
    );
    expect([r.sx, r.sy, r.sw, r.sh]).toEqual([0, 100, 400, 200]);
    expect([r.dx, r.dy, r.dw, r.dh]).toEqual([0, 0, 200, 100]);
  });

  test("fit letterboxes the whole bitmap in the middle", () => {
    const r = getImageDrawRect(
      { width: 200, height: 100, fillMode: "fit" },
      400,
      400
    );
    expect([r.sx, r.sy, r.sw, r.sh]).toEqual([0, 0, 400, 400]);
    expect([r.dx, r.dy, r.dw, r.dh]).toEqual([50, 0, 100, 100]);
  });
});

describe("image shadow (B40)", () => {
  test("no colour or nothing to see means no shadow", () => {
    expect(getImageShadow({ shadowBlur: 10 })).toBeNull();
    expect(getImageShadow({ shadowColor: "#000", shadowBlur: 0 })).toBeNull();
  });

  test("a hard offset shadow counts, glow overrides it", () => {
    expect(
      getImageShadow({
        shadowColor: "#000",
        shadowOffsetX: 3,
        shadowOffsetY: 0,
      })
    ).toEqual({ color: "#000", blur: 0, offsetX: 3, offsetY: 0 });
    expect(
      getImageShadow({
        shadowColor: "#000",
        shadowBlur: 4,
        shadowOffsetX: 3,
        glowColor: "#f0f",
        glowSize: 12,
      })
    ).toEqual({ color: "#f0f", blur: 12, offsetX: 0, offsetY: 0 });
  });

  test("device shadow follows Konva: blur by the smaller scale, offset by signed scale", () => {
    expect(
      toDeviceShadow({ color: "#000", blur: 10, offsetX: 4, offsetY: 5 }, -2, 3)
    ).toEqual({ color: "#000", blur: 20, offsetX: -8, offsetY: 15 });
  });

  test("a shadow alone sends the image through the composite (an Image node draws the shadow)", () => {
    const layer = { width: 10, height: 10, cornerRadius: 0 };
    expect(imageLayerNeedsComposite(layer)).toBe(false);
    expect(
      imageLayerNeedsComposite({ ...layer, shadowColor: "#000", shadowBlur: 8 })
    ).toBe(true);
    expect(
      imageLayerNeedsComposite({ ...layer, cornerRadius: [0, 4, 0, 0] })
    ).toBe(true);
    expect(
      imageLayerNeedsComposite({
        ...layer,
        adjustments: { ...DEFAULT_ADJUSTMENTS, blur: 1 },
      })
    ).toBe(true);
  });
});

describe("canvasCompositeDensity", () => {
  test("uses the bitmap's own resolution, never below 1", () => {
    expect(canvasCompositeDensity({ width: 100, height: 50 }, 300, 150)).toBe(
      3
    );
    expect(canvasCompositeDensity({ width: 100, height: 50 }, 50, 25)).toBe(1);
  });

  test("caps the longest side for smooth sliders", () => {
    const d = canvasCompositeDensity({ width: 1000, height: 500 }, 8000, 4000);
    expect(d * 1000).toBe(CANVAS_COMPOSITE_MAX_SIDE);
  });
});

describe("composeImageLayer", () => {
  test("a horizontal flip mirrors the pixels", () => {
    const src = patternPixels(4, 1);
    const out = composeImageLayer(
      fakeImage(4, 1, src),
      4,
      1,
      { width: 4, height: 1, flipHorizontal: true },
      1,
      createCanvas
    ) as unknown as FakeCanvas;
    for (let x = 0; x < 4; x++) {
      expect([...out.pixels.slice(x * 4, x * 4 + 4)]).toEqual([
        ...src.slice((3 - x) * 4, (3 - x) * 4 + 4),
      ]);
    }
  });

  test("adjustments touch only the drawn area of a fit image", () => {
    const src = new Uint8ClampedArray(2 * 2 * 4).fill(100);
    const out = composeImageLayer(
      fakeImage(2, 2, src),
      2,
      2,
      {
        width: 4,
        height: 2,
        fillMode: "fit",
        adjustments: { ...DEFAULT_ADJUSTMENTS, invert: true },
      },
      1,
      createCanvas
    ) as unknown as FakeCanvas;
    const [put] = out.ctx.ops("putImageData");
    expect(put.args).toEqual([1, 0, 2, 2]);
    // Bars stay transparent, the image is inverted
    expect(out.pixels[3]).toBe(0);
    expect(out.pixels[4]).toBe(155);
  });

  test("rounded corners mask the composite with destination-in", () => {
    const out = composeImageLayer(
      fakeImage(4, 4, patternPixels(4, 4)),
      4,
      4,
      { width: 4, height: 4, cornerRadius: 2 },
      2,
      createCanvas
    ) as unknown as FakeCanvas;
    expect([out.width, out.height]).toEqual([8, 8]);
    const [fill] = out.ctx.ops("fill");
    expect(fill.state.composite).toBe("destination-in");
    expect(fill.state.transform).toEqual([2, 0, 0, 2, 0, 0]);
  });
});
