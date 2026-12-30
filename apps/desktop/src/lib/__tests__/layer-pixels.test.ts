import { describe, expect, test } from "bun:test";
import { layerPixelSize, shownAt } from "@/lib/layer-pixels";

describe("the pixels of an image layer", () => {
  test("a picture shown at half its size has two pixels at each place", () => {
    expect(shownAt({ k: 2, origin: 0, picture: 4, size: 2 })).toEqual([
      0, 0, 1, 1,
    ]);
  });

  test("a flipped picture is read from the other side", () => {
    expect(
      shownAt({ isFlipped: true, k: 1, origin: 0, picture: 3, size: 3 })
    ).toEqual([2, 1, 0]);
  });

  test("the part that does not fit the layer is outside it", () => {
    expect(shownAt({ k: 1, origin: 1, picture: 4, size: 2 })).toEqual([
      -1, 0, 1, 2,
    ]);
  });

  test("a layer has whole pixels", () => {
    expect(layerPixelSize({ height: 0.2, width: 10.6 })).toEqual({
      height: 1,
      width: 11,
    });
  });
});
