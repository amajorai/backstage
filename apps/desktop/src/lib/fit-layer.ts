import { getLocalBox, type TextMeasure } from "@/lib/layer-geometry";
import { resizedText } from "@/lib/resized-text";
import type { Layer } from "@/stores/use-editor-store";

/**
 * Makes a layer as large as the canvas: "fit" keeps its shape and centres it,
 * "stretch" fills the canvas. Null for a group, which has no box of its own.
 */
export function fittedLayer(
  layer: Layer,
  canvas: { height: number; width: number },
  how: "fit" | "stretch",
  measure?: TextMeasure
): Partial<Layer> | null {
  const box = getLocalBox(layer, measure);
  if (!box) {
    return null;
  }
  let scaleX = box.width > 0 ? canvas.width / box.width : 1;
  let scaleY = box.height > 0 ? canvas.height / box.height : 1;
  if (how === "fit") {
    scaleX = Math.min(scaleX, scaleY);
    scaleY = scaleX;
  }
  const place = {
    rotation: 0,
    x: (canvas.width - box.width * scaleX) / 2 - box.x * scaleX,
    y: (canvas.height - box.height * scaleY) / 2 - box.y * scaleY,
  };
  if (layer.type !== "text") {
    return { ...place, scaleX, scaleY };
  }
  // A text is never stretched: its size or its width changes
  return how === "fit"
    ? { ...place, ...resizedText(layer, scaleX, scaleY) }
    : {
        rotation: 0,
        width: canvas.width + box.x * 2,
        x: -box.x,
        y: -box.y,
      };
}
