import Konva from "konva";
import { useState } from "react";
import {
  boundsOf,
  layerNodes,
} from "@/components/editor/konva-canvas/stage-nodes";
import type {
  Gesture,
  StageRefs,
  StageView,
} from "@/components/editor/konva-canvas/stage-view";
import type { Box } from "@/lib/canvas-snap";
import { withGroupLocks } from "@/lib/group-locks";
import type { Point } from "@/lib/paint-stroke";
import { useEditorStoreApi } from "@/stores/editor-store-context";

/** A smaller box is a click, in screen pixels. */
const MIN_BOX_SIZE = 5;

const boxBetween = (a: Point, b: Point): Box => ({
  height: Math.abs(a.y - b.y),
  width: Math.abs(a.x - b.x),
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
});

/**
 * Drag from an empty place: selects every layer the box touches. Not the
 * locked ones, as the page's own Background, which nearly every box touches.
 */
export function useSelectionBox(view: StageView, refs: StageRefs) {
  const store = useEditorStoreApi();
  const [box, setBox] = useState<Box | null>(null);

  const start = (point: Point, isAdding: boolean): Gesture => {
    if (!isAdding) {
      store.getState().setActiveLayers([]);
    }
    let area: Box | null = null;
    return {
      end: () => {
        setBox(null);
        if (!area) {
          return false;
        }
        const { activeLayerIds, layers, setActiveLayers } = store.getState();
        const free = withGroupLocks(layers)
          .filter((l) => l.visible && !l.locked)
          .map((l) => l.id);
        const touched = layerNodes(refs, free)
          .filter((node) =>
            Konva.Util.haveIntersection(area as Box, boundsOf([node]))
          )
          .map((node) => node.id());
        setActiveLayers(
          isAdding ? [...new Set([...activeLayerIds, ...touched])] : touched
        );
        return true;
      },
      move: (to) => {
        const next = boxBetween(point, to);
        const min = MIN_BOX_SIZE * view.screenInv;
        if (area || next.width >= min || next.height >= min) {
          area = next;
          setBox(next);
        }
      },
    };
  };

  return { box, start };
}
