import { describe, expect, test } from "bun:test";
import { installFakeBrowser, sourceImage } from "@/test-support/fake-browser";

installFakeBrowser();
const {
  applyRasterColorMap,
  dominantColors,
  extractRasterColors,
  recolorPixels,
} = await import("@/lib/raster-color");

type Rgba = [number, number, number, number];

/** RGBA pixels: `count` copies of each colour, in order. */
const pixels = (...runs: [Rgba, number][]): Uint8ClampedArray =>
  new Uint8ClampedArray(
    runs.flatMap(([rgba, count]) => Array.from({ length: count }, () => rgba).flat())
  );

describe("dominantColors", () => {
  test("most used first, as hex", () => {
    const data = pixels(
      [[200, 30, 30, 255], 2],
      [[30, 30, 200, 255], 5],
      [[30, 200, 30, 255], 3]
    );
    expect(dominantColors(data)).toEqual(["#1e1ec8", "#1ec81e", "#c81e1e"]);
  });

  test("skips transparent, near white and near black pixels", () => {
    const data = pixels(
      [[200, 30, 30, 100], 9],
      [[250, 250, 250, 255], 9],
      [[5, 5, 5, 255], 9],
      [[40, 120, 200, 255], 1]
    );
    expect(dominantColors(data)).toEqual(["#2878c8"]);
  });

  test("close shades merge into one averaged colour", () => {
    const data = pixels([[100, 100, 100, 255], 1], [[104, 100, 100, 255], 1]);
    expect(dominantColors(data)).toEqual(["#666464"]);
    // Two buckets apart but under 48 apart in RGB: the rarer one is dropped.
    const near = pixels([[100, 100, 100, 255], 3], [[130, 100, 100, 255], 1]);
    expect(dominantColors(near)).toEqual(["#646464"]);
  });

  test("at most eight colours", () => {
    const runs: [Rgba, number][] = [];
    for (let r = 0; r < 3; r++) {
      for (let g = 0; g < 3; g++) {
        runs.push([[20 + r * 100, 20 + g * 100, 120, 255], 1]);
      }
    }
    expect(dominantColors(pixels(...runs))).toHaveLength(8);
  });

  test("nothing usable gives no colours", () => {
    expect(dominantColors(new Uint8ClampedArray())).toEqual([]);
  });
});

describe("recolorPixels", () => {
  test("pixels within the tolerance take the new colour, alpha kept", () => {
    const data = pixels(
      [[255, 0, 0, 128], 1],
      [[230, 20, 10, 255], 1],
      [[0, 0, 255, 255], 1]
    );
    recolorPixels(data, { "#ff0000": "#00ff00" }, 40);
    expect([...data]).toEqual([
      0, 255, 0, 128, 0, 255, 0, 255, 0, 0, 255, 255,
    ]);
  });

  test("the first matching entry wins; bad hex entries are ignored", () => {
    const data = pixels([[10, 10, 10, 255], 1]);
    recolorPixels(
      data,
      { "#fff": "#000000", "0a0a0a": "#112233", "#0b0b0b": "#445566" },
      5
    );
    expect([...data]).toEqual([0x11, 0x22, 0x33, 255]);
  });

  test("a pixel outside the tolerance stays", () => {
    const data = pixels([[100, 100, 100, 255], 1]);
    recolorPixels(data, { "#000000": "#ffffff" }, 40);
    expect([...data]).toEqual([100, 100, 100, 255]);
  });
});

describe("image entry points", () => {
  // The fake canvas cannot read pixels back, as a canvas of a zero sized or
  // tainted image cannot. Both calls must settle instead of hanging.
  test("an unreadable canvas gives no colours (regression)", async () => {
    expect(await extractRasterColors(sourceImage(10, 10))).toEqual([]);
  });

  test("an unreadable canvas leaves the image as it was (regression)", async () => {
    const url = sourceImage(10, 10);
    expect(await applyRasterColorMap(url, { "#000000": "#ffffff" })).toBe(url);
  });

  test("an image that does not load gives no colours and no change", async () => {
    expect(await extractRasterColors("data:broken")).toEqual([]);
    expect(await applyRasterColorMap("data:broken", {})).toBe("data:broken");
  });
});
