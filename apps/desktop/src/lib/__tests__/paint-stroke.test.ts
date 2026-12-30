import { describe, expect, test } from "bun:test";
import { surfacePoint, surfaceRadius } from "@/lib/paint-stroke";

const surface = {
  flipH: false,
  flipV: false,
  height: 100,
  layerId: "a",
  mapping: { kx: 4, ky: 4, originX: 0, originY: 0 },
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  width: 200,
  x: 50,
  y: 20,
};

describe("painting on a layer's picture", () => {
  test("a point on the canvas becomes a pixel of the picture", () => {
    expect(surfacePoint({ x: 60, y: 30 }, surface)).toEqual({ x: 40, y: 40 });
  });

  test("a flipped layer is painted where the pointer is", () => {
    const flipped = { ...surface, flipH: true };
    expect(surfacePoint({ x: 60, y: 30 }, flipped)).toEqual({ x: 760, y: 40 });
  });

  test("a turned layer too", () => {
    const turned = { ...surface, rotation: 90 };
    const point = surfacePoint({ x: 40, y: 45 }, turned);
    expect(point.x).toBeCloseTo(100);
    expect(point.y).toBeCloseTo(40);
  });

  test("the brush has the size it shows on the canvas", () => {
    expect(surfaceRadius(20, surface)).toBe(40);
    expect(surfaceRadius(20, { ...surface, scaleX: 2, scaleY: 2 })).toBe(20);
    expect(surfaceRadius(0.1, surface)).toBe(1);
  });
});
