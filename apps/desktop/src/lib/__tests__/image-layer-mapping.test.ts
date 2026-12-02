import { describe, expect, test } from "bun:test";
import {
  getLayerBitmapMapping,
  type LayerBitmapMapping,
} from "@/lib/image-layer-mapping";

/** Bitmap pixel for a point in the layer's local units. */
const toBitmap = (m: LayerBitmapMapping, u: number, v: number) => ({
  x: m.originX + u * m.kx,
  y: m.originY + v * m.ky,
});

describe("getLayerBitmapMapping (B21, B46, B13)", () => {
  test("stretch: a photo shown at half size maps corners to bitmap corners", () => {
    // 4000x3000 bitmap shown as 400x300: one layer unit is 10 pixels
    const m = getLayerBitmapMapping({ width: 400, height: 300 }, 4000, 3000);
    expect(toBitmap(m, 0, 0)).toEqual({ x: 0, y: 0 });
    expect(toBitmap(m, 400, 300)).toEqual({ x: 4000, y: 3000 });
    expect(toBitmap(m, 200, 150)).toEqual({ x: 2000, y: 1500 });
  });

  test("stretch with a different aspect scales each axis on its own", () => {
    const m = getLayerBitmapMapping(
      { width: 100, height: 100, fillMode: "stretch" },
      200,
      50
    );
    expect(m).toEqual({ originX: 0, originY: 0, kx: 2, ky: 0.5 });
  });

  test("fill with a wider bitmap crops the sides equally", () => {
    // 2000x1000 bitmap in a square box: the centred 1000x1000 is shown
    const m = getLayerBitmapMapping(
      { width: 100, height: 100, fillMode: "fill" },
      2000,
      1000
    );
    expect(toBitmap(m, 0, 0)).toEqual({ x: 500, y: 0 });
    expect(toBitmap(m, 100, 100)).toEqual({ x: 1500, y: 1000 });
  });

  test("fill with a taller bitmap crops top and bottom equally", () => {
    const m = getLayerBitmapMapping(
      { width: 200, height: 100, fillMode: "fill" },
      1000,
      1000
    );
    // the box is 2:1, so the visible source is 1000x500, centred
    expect(toBitmap(m, 0, 0)).toEqual({ x: 0, y: 250 });
    expect(toBitmap(m, 200, 100)).toEqual({ x: 1000, y: 750 });
  });

  test("fit with a wider bitmap letterboxes top and bottom", () => {
    // 1000x500 bitmap in a 100x100 box: drawn 100x50, 25 units of bar each side
    const m = getLayerBitmapMapping(
      { width: 100, height: 100, fillMode: "fit" },
      1000,
      500
    );
    expect(m.kx).toBe(m.ky);
    expect(toBitmap(m, 0, 25)).toEqual({ x: 0, y: 0 });
    expect(toBitmap(m, 100, 75)).toEqual({ x: 1000, y: 500 });
    // a point in the bar maps outside the bitmap
    expect(toBitmap(m, 50, 0).y).toBeLessThan(0);
  });

  test("fit with a taller bitmap pillarboxes left and right", () => {
    const m = getLayerBitmapMapping(
      { width: 100, height: 100, fillMode: "fit" },
      500,
      1000
    );
    expect(toBitmap(m, 25, 0)).toEqual({ x: 0, y: 0 });
    expect(toBitmap(m, 75, 100)).toEqual({ x: 500, y: 1000 });
  });

  test("a matching aspect gives the same mapping in every mode", () => {
    const box = { width: 300, height: 200 };
    const expected = { originX: 0, originY: 0, kx: 2, ky: 2 };
    for (const fillMode of ["stretch", "fill", "fit"] as const) {
      const m = getLayerBitmapMapping({ ...box, fillMode }, 600, 400);
      // fit computes a zero bar as -0; adding 0 makes it +0 for toEqual
      expect({
        originX: m.originX + 0,
        originY: m.originY + 0,
        kx: m.kx,
        ky: m.ky,
      }).toEqual(expected);
    }
  });

  test("a box without size falls back to the bitmap size (1:1)", () => {
    expect(getLayerBitmapMapping({ width: 0, height: 0 }, 640, 480)).toEqual({
      originX: 0,
      originY: 0,
      kx: 1,
      ky: 1,
    });
  });

  test("an undecoded bitmap (size 0) gives identity, never NaN or Infinity", () => {
    const m = getLayerBitmapMapping(
      { width: 100, height: 100, fillMode: "fill" },
      0,
      0
    );
    expect(m).toEqual({ originX: 0, originY: 0, kx: 1, ky: 1 });
  });
});
