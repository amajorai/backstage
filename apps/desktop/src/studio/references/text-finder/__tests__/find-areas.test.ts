import { describe, expect, test } from "bun:test";
import {
  detectionSize,
  findAreas,
  growArea,
  type LikelyMap,
} from "@/studio/references/text-finder/find-areas";
import type { Area } from "@/studio/references/text-finder/picture";

const SIZE = { width: 64, height: 32 };

const mapWith = (patches: (Area & { likely: number })[]): LikelyMap => {
  const data = new Float32Array(SIZE.width * SIZE.height);
  for (const { left, top, right, bottom, likely } of patches) {
    for (let y = top; y < bottom; y += 1) {
      data.fill(likely, y * SIZE.width + left, y * SIZE.width + right);
    }
  }
  return { data, ...SIZE };
};

const PATCH = { left: 10, top: 10, right: 30, bottom: 20, likely: 0.9 };

describe("the size the detection model looks at", () => {
  test("is the nearest multiple of 32", () => {
    expect(detectionSize({ width: 640, height: 360 })).toEqual({
      width: 640,
      height: 352,
    });
  });

  test("is smaller for a large picture", () => {
    expect(detectionSize({ width: 1920, height: 1080 })).toEqual({
      width: 960,
      height: 544,
    });
  });

  test("is never nothing", () => {
    expect(detectionSize({ width: 10, height: 3 })).toEqual({
      width: 32,
      height: 32,
    });
  });
});

describe("growing a patch back", () => {
  test("moves every side by the same distance", () => {
    const grown = growArea(PATCH, SIZE);
    // 20 x 10 pixels x 1.4, over the 60 pixels around it.
    const distance = 280 / 60;
    expect(grown.left).toBeCloseTo(10 - distance, 5);
    expect(grown.top).toBeCloseTo(10 - distance, 5);
    expect(grown.right).toBeCloseTo(30 + distance, 5);
    expect(grown.bottom).toBeCloseTo(20 + distance, 5);
  });

  test("stays inside the picture", () => {
    const area = { left: 1, top: 1, right: 63, bottom: 31 };
    expect(growArea(area, SIZE)).toEqual({
      left: 0,
      top: 0,
      right: 64,
      bottom: 32,
    });
  });
});

describe("finding the pieces of text", () => {
  test("gives them in pixels of the picture", () => {
    const [area, ...others] = findAreas(mapWith([PATCH]), {
      width: 128,
      height: 96,
    });
    const grown = growArea(PATCH, SIZE);
    expect(others).toEqual([]);
    expect(area.left).toBeCloseTo(grown.left * 2, 5);
    expect(area.right).toBeCloseTo(grown.right * 2, 5);
    expect(area.top).toBeCloseTo(grown.top * 3, 5);
    expect(area.bottom).toBeCloseTo(grown.bottom * 3, 5);
  });

  test("keeps patches apart, and joins those that touch at a corner", () => {
    const first = { left: 2, top: 2, right: 8, bottom: 8, likely: 0.9 };
    const corner = { left: 8, top: 8, right: 14, bottom: 14, likely: 0.9 };
    const apart = { left: 40, top: 2, right: 50, bottom: 8, likely: 0.9 };
    expect(findAreas(mapWith([first, corner]), SIZE)).toHaveLength(1);
    expect(findAreas(mapWith([first, apart]), SIZE)).toHaveLength(2);
  });

  test("leaves out specks and patches that are hardly likely", () => {
    const speck = { left: 2, top: 2, right: 30, bottom: 4, likely: 0.9 };
    const faint = { ...PATCH, likely: 0.3 };
    expect(findAreas(mapWith([speck]), SIZE)).toEqual([]);
    expect(findAreas(mapWith([faint]), SIZE)).toEqual([]);
  });

  test("finds nothing in an empty picture", () => {
    expect(findAreas(mapWith([]), SIZE)).toEqual([]);
  });
});
