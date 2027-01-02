import { describe, expect, test } from "bun:test";
import {
  compareScale,
  cropGrey,
  greyCopy,
} from "@/studio/references/measure/picture-scale";
import { createImage, page } from "./synthetic";
import { seenFrom } from "./zoomed-pictures";

const sizeBetween = (...pair: Parameters<typeof compareScale>): number => {
  const change = compareScale(...pair);
  if (change.kind !== "zoom") {
    throw new Error(`no zoom but ${change.kind}`);
  }
  return Math.exp(change.logSize);
};

describe("a closer look at the same picture", () => {
  test("is found with its size, wherever it closes in on", () => {
    const wide = seenFrom(1);
    for (const view of [
      { size: 1.1 },
      { size: 1.4 },
      { size: 1.25, focusX: 0.2, focusY: 0.8 },
    ]) {
      const size = sizeBetween(wide, seenFrom(1, view));
      expect(Math.abs(size - view.size)).toBeLessThan(0.05);
    }
  });

  test("going back out is a size under 1", () => {
    const size = sizeBetween(seenFrom(2, { size: 1.3 }), seenFrom(2));
    expect(Math.abs(size - 1 / 1.3)).toBeLessThan(0.05);
  });

  test("the same picture stands still", () => {
    expect(compareScale(seenFrom(3), seenFrom(3)).kind).toBe("still");
  });

  test("a picture that slides, and another picture, are no zoom", () => {
    expect(compareScale(seenFrom(4), seenFrom(4, { slide: 0.03 })).kind).toBe(
      "unclear"
    );
    const pages = [1, 2].map((seed) => greyCopy(createImage(page(seed))));
    expect(compareScale(pages[0], pages[1]).kind).toBe("unclear");
  });
});

describe("the grey copy", () => {
  test("is small and keeps the shape", () => {
    const { width, height } = seenFrom(1);
    expect([width, height]).toEqual([96, 54]);
  });

  test("loses its border, unless too little is left", () => {
    const framed = greyCopy(
      createImage((x) => (x < 160 ? [0, 0, 0] : [200, 200, 200]))
    );
    const inside = { left: 160, top: 0, right: 640, bottom: 360 };
    const cropped = cropGrey(framed, inside, 640);
    expect(cropped.width).toBe(72);
    expect(Math.min(...cropped.data)).toBeGreaterThan(190);
    expect(cropGrey(framed, { ...inside, right: 200 }, 640)).toBe(framed);
  });
});
