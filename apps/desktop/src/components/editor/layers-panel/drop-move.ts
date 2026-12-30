// Where a row that is let go in the panel lands in the stack.
import { buildParentMap, getSpanEnd } from "@/lib/layer-stack";
import type { Layer } from "@/stores/use-editor-store";

export interface RowDrop {
  /** Above or below the row, as the panel shows it (top layer first). */
  dropPosition: "before" | "after";
  dropRealIdx: number;
  fromRealIdx: number;
  /** Above the first row or below the last one: outside every group. */
  isOutside: boolean;
}

/** What to give `reorderLayers`, or null when the row stays where it is. */
export function dropMove(
  layers: readonly Layer[],
  { dropPosition, dropRealIdx, fromRealIdx, isOutside }: RowDrop
): { parentId: string | null; toIndex: number } | null {
  const dragging = layers[fromRealIdx];
  const target = layers[dropRealIdx];
  if (!(dragging && target)) {
    return null;
  }
  const isAbove = dropPosition === "before";
  if (isOutside) {
    return { parentId: null, toIndex: isAbove ? layers.length - 1 : 0 };
  }
  const parents = buildParentMap(layers);
  const isOnItself =
    dropRealIdx >= fromRealIdx &&
    dropRealIdx < getSpanEnd(layers, fromRealIdx, parents);
  if (isOnItself) {
    return null;
  }
  // The layer comes to lie right under the one at `slot`. The panel shows the
  // stack upside down, so above a row is after its layer
  let slot = isAbove ? dropRealIdx + 1 : dropRealIdx;
  let parentId = parents.get(target.id) ?? null;
  if (target.type === "group") {
    // A group row stands for its whole span: above the row is above the
    // group, below the row is the top of its children. A group does not go
    // into another group this way (B9)
    slot = getSpanEnd(layers, dropRealIdx, parents);
    if (!isAbove && dragging.type !== "group") {
      parentId = target.id;
    }
  }
  // A layer that comes from below leaves its own place free
  return { parentId, toIndex: fromRealIdx < slot ? slot - 1 : slot };
}
