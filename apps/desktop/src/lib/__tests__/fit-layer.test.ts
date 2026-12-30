import { describe, expect, test } from "bun:test";
import { fittedLayer } from "@/lib/fit-layer";
import type { Layer } from "@/stores/use-editor-store";

const CANVAS = { height: 100, width: 200 };

const layer = (fields: object) =>
  ({
    height: 50,
    id: "a",
    rotation: 30,
    scaleX: 1,
    scaleY: 1,
    visible: true,
    width: 50,
    x: 7,
    y: 9,
    ...fields,
  }) as Layer;

describe("a layer made as large as the canvas", () => {
  test("fit keeps the shape and centres it", () => {
    expect(fittedLayer(layer({ type: "image" }), CANVAS, "fit")).toEqual({
      rotation: 0,
      scaleX: 2,
      scaleY: 2,
      x: 50,
      y: 0,
    });
  });

  test("stretch fills the canvas", () => {
    expect(fittedLayer(layer({ type: "image" }), CANVAS, "stretch")).toEqual({
      rotation: 0,
      scaleX: 4,
      scaleY: 2,
      x: 0,
      y: 0,
    });
  });

  test("an ellipse is placed by its middle", () => {
    const ellipse = layer({ shapeType: "ellipse", type: "shape" });
    expect(fittedLayer(ellipse, CANVAS, "fit")).toMatchObject({
      x: 100,
      y: 50,
    });
  });

  test("a text gets another size, not a stretch", () => {
    const text = layer({ fontSize: 20, text: "Hi", type: "text", width: 100 });
    const measure = () => ({ height: 25, width: 100 });
    expect(fittedLayer(text, CANVAS, "fit", measure)).toEqual({
      fontSize: 40,
      rotation: 0,
      width: 200,
      x: 0,
      y: 25,
    });
  });

  test("a group has no box", () => {
    expect(fittedLayer(layer({ type: "group" }), CANVAS, "fit")).toBeNull();
  });
});
