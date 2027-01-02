import { describe, expect, test } from "bun:test";
import { paint } from "@/studio/references/text-finder/__tests__/paint";
import {
  mixFor,
  padRight,
  type Scaling,
  toPlanes,
} from "@/studio/references/text-finder/picture";

const AS_IT_IS: Scaling = { mean: [0, 0, 0], spread: [1, 1, 1] };

/** What a row of numbers becomes with a mix. */
const mixRow = (row: number[], from: number, to: number, size: number) => {
  const mix = mixFor(from, to, row.length, size);
  return Array.from({ length: size }, (_, index) => {
    let sum = 0;
    for (let at = 0; at < mix.count[index]; at += 1) {
      sum += row[mix.first[index] + at] * mix.weights[index * mix.most + at];
    }
    return Math.round(sum * 100) / 100;
  });
};

describe("mixing a row of pixels", () => {
  test("the same size changes nothing", () => {
    expect(mixRow([10, 20, 30, 40], 0, 4, 4)).toEqual([10, 20, 30, 40]);
  });

  test("growing draws straight lines between neighbours", () => {
    expect(mixRow([0, 100], 0, 2, 4)).toEqual([0, 25, 75, 100]);
  });

  test("shrinking looks at every pixel, so thin strokes stay", () => {
    const row = [0, 0, 0, 80, 0, 0, 0, 0];
    expect(Math.max(...mixRow(row, 0, 8, 2))).toBeGreaterThan(10);
  });

  test("one colour stays that colour at every size", () => {
    const row = [50, 50, 50, 50, 50, 50, 50];
    for (const size of [1, 3, 7, 20]) {
      expect(mixRow(row, 0, 7, size)).toEqual(new Array(size).fill(50));
    }
  });

  test("takes only the part it is asked for", () => {
    expect(mixRow([10, 20, 30, 40], 1, 3, 2)).toEqual([20, 30]);
  });
});

describe("a picture as planes", () => {
  test("gives blue, then green, then red, from 0 to 1", () => {
    const picture = paint(2, 1, (x) => (x === 0 ? [255, 51, 0] : [0, 0, 255]));
    const area = { left: 0, top: 0, right: 2, bottom: 1 };
    const planes = toPlanes(picture, area, { width: 2, height: 1 }, AS_IT_IS);
    const expected = [0, 1, 0.2, 0, 1, 0];
    expect(planes.data.length).toBe(expected.length);
    for (const [index, value] of expected.entries()) {
      expect(planes.data[index]).toBeCloseTo(value, 5);
    }
  });

  test("takes out the mean and the spread of each plane", () => {
    const picture = paint(1, 1, () => [255, 255, 255]);
    const area = { left: 0, top: 0, right: 1, bottom: 1 };
    const planes = toPlanes(
      picture,
      area,
      { width: 1, height: 1 },
      { mean: [0.5, 0.2, 0], spread: [0.5, 1, 2] }
    );
    expect(planes.data[0]).toBeCloseTo(1, 5);
    expect(planes.data[1]).toBeCloseTo(0.8, 5);
    expect(planes.data[2]).toBeCloseTo(0.5, 5);
  });

  test("cuts a part out, in both directions", () => {
    const picture = paint(4, 4, (x, y) => [0, 0, y * 40 + x * 10]);
    const area = { left: 1, top: 2, right: 3, bottom: 4 };
    const planes = toPlanes(picture, area, { width: 2, height: 2 }, AS_IT_IS);
    const blue = Array.from(planes.data.subarray(0, 4), (value) =>
      Math.round(value * 255)
    );
    expect(blue).toEqual([90, 100, 130, 140]);
  });
});

describe("filling up on the right", () => {
  test("adds zeros to every row", () => {
    const planes = {
      data: Float32Array.from([1, 2, 3, 4, 5, 6]),
      width: 1,
      height: 2,
    };
    const wide = padRight(planes, 2);
    expect(wide.width).toBe(2);
    expect(wide.height).toBe(2);
    expect(Array.from(wide.data)).toEqual([1, 0, 2, 0, 3, 0, 4, 0, 5, 0, 6, 0]);
  });

  test("leaves wide ones alone", () => {
    const planes = { data: new Float32Array(9), width: 3, height: 1 };
    expect(padRight(planes, 2)).toBe(planes);
  });
});
