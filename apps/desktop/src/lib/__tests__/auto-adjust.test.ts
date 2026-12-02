import { describe, expect, test } from "bun:test";
import { adjustmentsFromPixels } from "@/lib/auto-adjust";

describe("adjustmentsFromPixels", () => {
  const solid = (rgba: number[], count = 4) =>
    new Uint8ClampedArray(Array.from({ length: count }, () => rgba).flat());

  test("a flat mid grey gets contrast and saturation, no brightness", () => {
    const result = adjustmentsFromPixels(solid([128, 128, 128, 255]));
    expect(Math.abs(result.brightness ?? 1)).toBe(0);
    expect(result).toMatchObject({ contrast: 50, saturation: 21, hue: 0 });
  });

  test("black and white has its full range: no contrast added", () => {
    const data = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]);
    expect(adjustmentsFromPixels(data)).toMatchObject({
      brightness: 0,
      contrast: 0,
      saturation: 21,
    });
  });

  test("a dark picture is brightened; pure red is desaturated a little", () => {
    expect(adjustmentsFromPixels(solid([10, 10, 10, 255])).brightness).toBe(37);
    expect(adjustmentsFromPixels(solid([255, 0, 0, 255]))).toMatchObject({
      brightness: 16,
      saturation: -19,
    });
  });

  test("only transparent pixels change nothing", () => {
    expect(adjustmentsFromPixels(solid([200, 30, 30, 5]))).toEqual({});
    expect(adjustmentsFromPixels(new Uint8ClampedArray())).toEqual({});
  });

  test("every result resets the effects that are not computed", () => {
    expect(adjustmentsFromPixels(solid([90, 120, 200, 255]))).toMatchObject({
      blur: 0,
      sharpen: 0,
      invert: false,
      sepia: false,
      grayscale: false,
    });
  });
});
