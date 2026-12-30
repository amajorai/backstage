// Moving layers over the page, and up or down in the stack.
import {
  type LayerMoves,
  planAlign,
  planDistribute,
  planTranslate,
} from "@/lib/layer-arrange";
import { moveUnitStep, moveUnitToEdge, reorderStack } from "@/lib/layer-stack";
import { measureTextLayer } from "@/lib/text-measure";
import { pageLayers, setPageLayers } from "@/stores/editor-store/page-layers";
import type {
  EditorGet,
  EditorSet,
  EditorState,
  Layer,
} from "@/stores/editor-store/types";
import { alignLabel, pagesWithMoves } from "@/stores/editor-store-helpers";

type ArrangeActions = Pick<
  EditorState,
  | "alignLayers"
  | "arrangeLayer"
  | "distributeLayers"
  | "moveLayer"
  | "nudgeLayers"
  | "reorderLayers"
>;

/** Arrow keys pressed within this pause belong to one nudge undo step. */
const NUDGE_BURST_MS = 1000;

export function createArrangeActions(
  set: EditorSet,
  get: EditorGet
): ArrangeActions {
  // Last nudge: which layers, when, and the history index right after it. Any
  // other history change in between (an edit, undo) starts a new step.
  let lastNudge = { key: "", at: 0, historyIndex: Number.NaN };

  const applyMoves = (moves: LayerMoves) => {
    const { activePageIndex, pages } = get();
    const newPages = pagesWithMoves(pages, activePageIndex, moves);
    set({ pages: newPages, layers: newPages[activePageIndex].layers });
  };

  /** A new order as one undo step; `null` means nothing to do. */
  const restack = (label: string, layers: Layer[] | null) => {
    if (layers) {
      get().pushHistory(label);
      setPageLayers(set, get, layers);
    }
  };

  return {
    alignLayers: (ids, edges) => {
      const { canvasHeight, canvasWidth, layers } = get();
      const moves = planAlign(
        layers,
        ids,
        edges,
        { width: canvasWidth, height: canvasHeight },
        measureTextLayer
      );
      // Already aligned: no undo step (B2 pattern)
      if (moves.size > 0) {
        get().pushHistory(alignLabel(edges));
        applyMoves(moves);
      }
    },

    distributeLayers: (ids, axis, mode) => {
      const moves = planDistribute(
        get().layers,
        ids,
        axis,
        mode,
        measureTextLayer
      );
      if (moves.size > 0) {
        get().pushHistory(
          axis === "horizontal"
            ? "Distribute Horizontally"
            : "Distribute Vertically"
        );
        applyMoves(moves);
      }
    },

    nudgeLayers: (ids, dx, dy) => {
      const { activePageIndex, historyIndex, layers } = get();
      const moves = planTranslate(layers, ids, dx, dy);
      if (moves.size === 0) {
        return;
      }
      const now = Date.now();
      const key = `${activePageIndex}|${[...ids].sort((a, b) => a.localeCompare(b)).join(",")}`;
      const continuesBurst =
        key === lastNudge.key &&
        now - lastNudge.at < NUDGE_BURST_MS &&
        historyIndex === lastNudge.historyIndex;
      if (!continuesBurst) {
        get().pushHistory("Nudge");
      }
      applyMoves(moves);
      lastNudge = { key, at: now, historyIndex: get().historyIndex };
    },

    // Ordering works on units (a group header with its whole span, or one
    // layer) among siblings, so groups stay whole (B9); see lib/layer-stack.ts
    moveLayer: (id, direction) =>
      restack("Reorder Layer", moveUnitStep(pageLayers(get), id, direction)),

    // A group moves with its span; the moved unit joins or leaves groups by
    // where it lands, or as the caller says (B9, B47)
    reorderLayers: (fromIndex, toIndex, parentId) =>
      restack(
        "Reorder Layers",
        reorderStack(pageLayers(get), fromIndex, toIndex, parentId)
      ),

    arrangeLayer: (id, edge) =>
      restack(
        edge === "front" ? "Bring to Front" : "Send to Back",
        moveUnitToEdge(pageLayers(get), id, edge)
      ),
  };
}
