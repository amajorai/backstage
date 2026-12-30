import { describe, expect, test } from "bun:test";
import { type CroppableLayer, cropPlan } from "@/lib/crop-layer";

const layer: CroppableLayer = {
  height: 100,
  scaleX: 1,
  scaleY: 1,
  width: 200,
  x: 50,
  y: 20,
};
const picture = { height: 400, width: 800 };

describe("cropping an image layer", () => {
  test("takes the pixels under the crop at the picture's own size", () => {
    expect(
      cropPlan(layer, picture, { height: 50, width: 100, x: 100, y: 20 })
    ).toEqual({
      layer: { height: 50, width: 100, x: 100, y: 20 },
      source: { height: 200, width: 400, x: 200, y: 0 },
    });
  });

  test("a flipped layer keeps what is seen, not what is behind it", () => {
    expect(
      cropPlan({ ...layer, flipHorizontal: true }, picture, {
        height: 100,
        width: 50,
        x: 50,
        y: 20,
      })
    ).toEqual({
      layer: { height: 100, width: 50, x: 50, y: 20 },
      source: { height: 400, width: 200, x: 600, y: 0 },
    });
  });

  test("the crop stops at the layer's edge", () => {
    expect(
      cropPlan(layer, picture, { height: 500, width: 500, x: 0, y: 0 })
    ).toEqual({
      layer: { height: 100, width: 200, x: 50, y: 20 },
      source: { height: 400, width: 800, x: 0, y: 0 },
    });
  });

  test("nothing of the picture inside: no crop", () => {
    expect(
      cropPlan(layer, picture, { height: 10, width: 10, x: 0, y: 0 })
    ).toBeNull();
  });
});
