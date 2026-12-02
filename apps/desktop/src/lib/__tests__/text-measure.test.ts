import { describe, expect, test } from "bun:test";
import { measureTextLayer, registerTextMeasurer } from "@/lib/text-measure";
import type { TextLayer } from "@/stores/use-editor-store";

describe("measureTextLayer", () => {
  const layer = { id: "t1", type: "text" } as unknown as TextLayer;

  test("asks each registered canvas until one knows the layer", () => {
    expect(measureTextLayer(layer)).toBeNull();
    const asked: string[] = [];
    const offA = registerTextMeasurer(() => {
      asked.push("a");
      return null;
    });
    const offB = registerTextMeasurer(() => {
      asked.push("b");
      return { width: 120, height: 40 };
    });

    expect(measureTextLayer(layer)).toEqual({ width: 120, height: 40 });
    expect(asked).toEqual(["a", "b"]);

    offB();
    expect(measureTextLayer(layer)).toBeNull();
    offA();
    offA();
    expect(measureTextLayer(layer)).toBeNull();
  });
});
