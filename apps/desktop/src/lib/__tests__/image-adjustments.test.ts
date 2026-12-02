import { describe, expect, test } from "bun:test";
import {
  applyAdjustments,
  blurPixels,
  hasAdjustments,
  type PixelBuffer,
  sharpenPixels,
} from "@/lib/image-adjustments";
import {
  DEFAULT_ADJUSTMENTS,
  type LayerAdjustments,
} from "@/stores/use-editor-store";

/** One grey channel per pixel, opaque unless an alpha is given. */
const grey = (
  width: number,
  height: number,
  value: (x: number, y: number) => number,
  alpha: (x: number, y: number) => number = () => 255
): PixelBuffer => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const v = value(x, y);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = alpha(x, y);
    }
  }
  return { data, width, height };
};

const at = (buf: PixelBuffer, x: number, y: number, c = 0): number =>
  buf.data[(y * buf.width + x) * 4 + c];

const adjust = (over: Partial<LayerAdjustments>): LayerAdjustments => ({
  ...DEFAULT_ADJUSTMENTS,
  ...over,
});

describe("hasAdjustments", () => {
  test("defaults and a missing object change nothing", () => {
    expect(hasAdjustments(undefined)).toBe(false);
    expect(hasAdjustments(DEFAULT_ADJUSTMENTS)).toBe(false);
  });

  test("any single setting counts", () => {
    expect(hasAdjustments(adjust({ sharpen: 0.2 }))).toBe(true);
    expect(hasAdjustments(adjust({ invert: true }))).toBe(true);
    expect(hasAdjustments(adjust({ hue: -10 }))).toBe(true);
  });
});

describe("sharpen is an unsharp mask (B35)", () => {
  const edge = () => grey(8, 3, (x) => (x < 4 ? 80 : 160));

  test("a flat area is left alone (Konva Enhance stretched it instead)", () => {
    const flat = grey(6, 6, () => 100);
    sharpenPixels(flat, 2, 1);
    expect(new Set(flat.data.filter((_, i) => i % 4 !== 3))).toEqual(
      new Set([100])
    );
  });

  test("an edge gets steeper: darker on the dark side, brighter on the light side", () => {
    const buf = edge();
    sharpenPixels(buf, 1, 1);
    expect(at(buf, 3, 1)).toBeLessThan(80);
    expect(at(buf, 4, 1)).toBeGreaterThan(160);
    expect(at(buf, 0, 1)).toBe(80);
    expect(at(buf, 7, 1)).toBe(160);
  });
});

describe("blur", () => {
  test("spreads an edge symmetrically and keeps flat areas", () => {
    const buf = grey(12, 1, (x) => (x < 6 ? 0 : 240));
    blurPixels(buf, 4);
    expect(at(buf, 0, 0)).toBe(0);
    expect(at(buf, 11, 0)).toBe(240);
    expect(at(buf, 5, 0)).toBeGreaterThan(0);
    expect(at(buf, 6, 0)).toBeLessThan(240);
    expect(at(buf, 5, 0) + at(buf, 6, 0)).toBeCloseTo(240, -1);
  });

  test("transparent neighbours do not darken the colour of an edge", () => {
    // White opaque left half, transparent black right half
    const buf = grey(
      8,
      1,
      (x) => (x < 4 ? 255 : 0),
      (x) => (x < 4 ? 255 : 0)
    );
    blurPixels(buf, 4);
    expect(at(buf, 3, 0, 3)).toBeLessThan(255);
    expect(at(buf, 3, 0)).toBe(255);
    expect(at(buf, 4, 0)).toBe(255);
  });

  test("the radius is in layer units: a 2x buffer blurs twice as many pixels", () => {
    const small = grey(16, 1, (x) => (x < 8 ? 0 : 200));
    const large = grey(32, 1, (x) => (x < 16 ? 0 : 200));
    applyAdjustments(small, adjust({ blur: 4 }), 1);
    applyAdjustments(large, adjust({ blur: 4 }), 2);
    for (let x = 0; x < 16; x++) {
      expect(
        Math.abs(at(large, x * 2, 0) - at(small, x, 0))
      ).toBeLessThanOrEqual(30);
    }
    // The blur reaches 4 px from the edge at 1x and 8 px at 2x
    expect(at(small, 4, 0)).toBeGreaterThan(0);
    expect(at(small, 3, 0)).toBe(0);
    expect(at(large, 9, 0)).toBeGreaterThan(0);
    expect(at(large, 7, 0)).toBe(0);
  });
});

describe("applyAdjustments", () => {
  test("brightness is additive like Konva Brighten (not the CSS multiply)", () => {
    const buf = grey(1, 1, () => 100);
    applyAdjustments(buf, adjust({ brightness: 20 }));
    // CSS brightness(1.2) would give 120
    expect(at(buf, 0, 0)).toBe(151);
  });

  test("invert, sepia and grayscale run in Konva's order", () => {
    const buf: PixelBuffer = {
      data: new Uint8ClampedArray([200, 100, 50, 255]),
      width: 1,
      height: 1,
    };
    applyAdjustments(buf, adjust({ invert: true, grayscale: true }));
    // invert -> (55, 155, 205), grayscale 0.34/0.5/0.16
    const v = Math.round(0.34 * 55 + 0.5 * 155 + 0.16 * 205);
    expect([...buf.data]).toEqual([v, v, v, 255]);
  });

  test("leaves alpha untouched for colour steps", () => {
    const buf = grey(
      2,
      1,
      () => 90,
      () => 128
    );
    applyAdjustments(buf, adjust({ contrast: 40, saturation: 50 }));
    expect(at(buf, 0, 0, 3)).toBe(128);
    expect(at(buf, 1, 0, 3)).toBe(128);
  });
});
