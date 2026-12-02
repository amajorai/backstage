/**
 * Live text measurement for lib/layer-geometry.ts.
 *
 * Text layers store no height: Konva measures it after wrapping. Each mounted
 * editor canvas registers a measurer that reads the Konva Text node of a
 * layer; geometry callers (store actions, panels) use measureTextLayer, which
 * asks every registered canvas and falls back to the estimate in
 * layer-geometry when no canvas shows the layer.
 */
import type { TextBoxSize } from "@/lib/layer-geometry";
import type { TextLayer } from "@/stores/use-editor-store";

type Measurer = (layer: TextLayer) => TextBoxSize | null;

const measurers = new Set<Measurer>();

/** Register a canvas measurer; returns the unregister function. */
export const registerTextMeasurer = (measurer: Measurer): (() => void) => {
  measurers.add(measurer);
  return () => {
    measurers.delete(measurer);
  };
};

export const measureTextLayer = (layer: TextLayer): TextBoxSize | null => {
  for (const measurer of measurers) {
    const size = measurer(layer);
    if (size) {
      return size;
    }
  }
  return null;
};
