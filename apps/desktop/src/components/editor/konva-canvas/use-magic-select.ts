// Magic select: a click selects what has the same colour, a drag draws a
// lasso, and Delete erases what is selected.
import { toast } from "@yusufceng1z/ding-react";
import { useEffect, useState } from "react";
import { cachedImage } from "@/components/editor/konva-canvas/cached-image";
import type {
  Gesture,
  StageEvent,
  StageRefs,
} from "@/components/editor/konva-canvas/stage-view";
import { useCanvasKeys } from "@/components/editor/konva-canvas/use-canvas-keys";
import { withGroupLocks } from "@/lib/group-locks";
import {
  layerPixelSize,
  layerPixels,
  withoutSelection,
} from "@/lib/layer-pixels";
import {
  addToMask,
  buildSelectionSegments,
  fillPolygon,
  floodFill,
  type SelectionSegments,
  subtractFromMask,
} from "@/lib/magic-select";
import { layerPoint, type Point } from "@/lib/paint-stroke";
import { shortcutKey } from "@/lib/shortcut-key";
import {
  useEditorStore,
  useEditorStoreApi,
} from "@/stores/editor-store-context";
import type { ImageLayer, Layer } from "@/stores/use-editor-store";

/** Shorter paths are clicks with a shaky hand. */
const MIN_LASSO_POINTS = 5;
/** Between two points of a lasso, in layer units. */
const LASSO_STEP = 2;

export interface MagicSelection {
  layer: ImageLayer;
  mask: Uint8Array;
  segments: SelectionSegments;
}

export interface Lasso {
  layer: ImageLayer;
  /** Grows while the lasso is drawn. */
  points: Point[];
}

type Combine = "add" | "replace" | "subtract";

function combined(
  before: MagicSelection | null,
  layer: ImageLayer,
  picked: Uint8Array,
  how: Combine
): MagicSelection {
  const { height, width } = layerPixelSize(layer);
  let mask = picked;
  if (before?.layer.id === layer.id && before.mask.length === picked.length) {
    if (how === "add") {
      mask = addToMask(before.mask, picked);
    } else if (how === "subtract") {
      mask = subtractFromMask(before.mask, picked);
    }
  }
  return { layer, mask, segments: buildSelectionSegments(mask, width, height) };
}

const isOnLayer = (layer: ImageLayer, point: Point): boolean => {
  const { x, y } = layerPoint(point, layer);
  return x >= 0 && x <= layer.width && y >= 0 && y <= layer.height;
};

function imageUnder(layers: readonly Layer[], point: Point): ImageLayer | null {
  for (const layer of [...withGroupLocks(layers)].reverse()) {
    const canSelect = layer.type === "image" && layer.visible && !layer.locked;
    if (canSelect && isOnLayer(layer, point)) {
      return layer;
    }
  }
  return null;
}

const clamp = (value: number, max: number): number =>
  Math.max(0, Math.min(max, value));

export function useMagicSelect(refs: StageRefs) {
  const store = useEditorStoreApi();
  const isActive = useEditorStore((s) => s.activeTool === "magic-select");
  const [selection, setSelection] = useState<MagicSelection | null>(null);
  const [lasso, setLasso] = useState<Lasso | null>(null);

  useEffect(() => {
    if (!isActive) {
      setSelection(null);
      setLasso(null);
    }
  }, [isActive]);

  const start = (point: Point): Gesture | null => {
    const layer = imageUnder(store.getState().layers, point);
    if (!layer) {
      return null;
    }
    const points = [layerPoint(point, layer)];
    setLasso({ layer, points });
    return {
      end: ({ evt }) => {
        setLasso(null);
        if (points.length < MIN_LASSO_POINTS) {
          return false;
        }
        if (store.getState().activeTool === "magic-select") {
          const { height, width } = layerPixelSize(layer);
          const picked = fillPolygon(points, width, height);
          const how = evt.altKey ? "subtract" : "add";
          setSelection((before) => combined(before, layer, picked, how));
        }
        return true;
      },
      move: (next) => {
        const inside = layerPoint(next, layer);
        const to = {
          x: clamp(inside.x, layer.width),
          y: clamp(inside.y, layer.height),
        };
        const last = points.at(-1) ?? to;
        if (Math.hypot(to.x - last.x, to.y - last.y) >= LASSO_STEP) {
          points.push(to);
        }
      },
    };
  };

  const pick = async (point: Point, { evt }: StageEvent) => {
    const { layers, magicSelectTolerance } = store.getState();
    const layer = imageUnder(layers, point);
    if (!layer) {
      setSelection(null);
      return;
    }
    let how: Combine = "replace";
    if (evt.shiftKey) {
      how = "add";
    } else if (evt.altKey) {
      how = "subtract";
    }
    try {
      const img = await cachedImage(refs.imageCache, layer.dataUrl);
      const { data, height, width } = layerPixels(layer, img);
      const { x, y } = layerPoint(point, layer);
      const picked = floodFill(data, width, height, x, y, magicSelectTolerance);
      if (store.getState().activeTool === "magic-select") {
        setSelection((before) => combined(before, layer, picked, how));
      }
    } catch {
      toast.error("Failed to read the image");
    }
  };

  const erase = async ({ layer: { id }, mask }: MagicSelection) => {
    const layer = store.getState().layers.find((l) => l.id === id);
    if (layer?.type !== "image") {
      return;
    }
    try {
      const img = await cachedImage(refs.imageCache, layer.dataUrl);
      const dataUrl = withoutSelection(layer, img, mask);
      const { pushHistory, updateLayer } = store.getState();
      pushHistory("Magic Erase");
      updateLayer(id, { dataUrl });
      setSelection(null);
    } catch {
      toast.error("Failed to erase the selection");
    }
  };

  useCanvasKeys((e) => {
    if (!selection) {
      return;
    }
    const isDeselect = (e.ctrlKey || e.metaKey) && shortcutKey(e) === "d";
    if (e.key === "Escape" || isDeselect) {
      e.preventDefault();
      setSelection(null);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      erase(selection);
    }
  });

  return { lasso, pick, selection, start };
}
