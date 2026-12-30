// Dragging a row to another place, or into a group.
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  dropMove,
  type RowDrop,
} from "@/components/editor/layers-panel/drop-move";
import { useEditorStore } from "@/stores/editor-store-context";
import type { EditorState, Layer } from "@/stores/use-editor-store";

type LayerMoves = Pick<
  EditorState,
  "layers" | "moveLayerToGroup" | "reorderLayers"
>;

interface DropHit {
  realIdx: number;
  isGroup: boolean;
  groupId: string | null;
  position: "before" | "after";
  intoGroup: boolean;
  isOutside: boolean;
}

/** Where a drop on a row lands: a group takes it in its middle third. */
function dropOnRow(row: HTMLElement, rect: DOMRect, clientY: number): DropHit {
  const isGroup = row.getAttribute("data-is-group") === "true";
  const groupId = row.getAttribute("data-group-id");
  const at = clientY - rect.top;
  const hit = {
    realIdx: Number(row.getAttribute("data-real-idx")),
    isGroup,
    groupId,
    isOutside: false,
  };
  if (!(isGroup && groupId)) {
    return {
      ...hit,
      position: at < rect.height / 2 ? "before" : "after",
      intoGroup: false,
    };
  }
  const isBelowMiddle = at > (rect.height * 2) / 3;
  return {
    ...hit,
    position: isBelowMiddle ? "after" : "before",
    intoGroup: at >= rect.height / 3 && !isBelowMiddle,
  };
}

/** A drop above the first row or below the last one, outside every group. */
function dropAtEdge(row: HTMLElement, position: DropHit["position"]): DropHit {
  return {
    realIdx: Number(row.getAttribute("data-real-idx")),
    isGroup: false,
    groupId: null,
    position,
    intoGroup: false,
    isOutside: true,
  };
}

/** The row under the pointer, and whether a drop lands before, after or in it. */
function hitAtY(
  container: HTMLElement | null,
  clientY: number
): DropHit | null {
  const rows = [
    ...(container?.querySelectorAll<HTMLElement>("[data-real-idx]") ?? []),
  ];
  for (const row of rows) {
    const rect = row.getBoundingClientRect();
    if (clientY >= rect.top && clientY < rect.bottom) {
      return dropOnRow(row, rect, clientY);
    }
  }
  const first = rows.at(0);
  const last = rows.at(-1);
  if (first && clientY < first.getBoundingClientRect().top) {
    return dropAtEdge(first, "before");
  }
  if (last && clientY >= last.getBoundingClientRect().bottom) {
    return dropAtEdge(last, "after");
  }
  return null;
}

interface DragState extends RowDrop {
  active: boolean;
  dropIntoGroupId: string | null;
  startY: number;
}

/** The group a drop goes into; a layer already in it only changes places. */
function groupToEnter(hit: DropHit, dragging: Layer | undefined) {
  const { groupId, intoGroup, isGroup } = hit;
  const isAlreadyInside =
    dragging !== undefined && dragging.groupId === groupId;
  return intoGroup && isGroup && groupId && !isAlreadyInside ? groupId : null;
}

/** Puts the dragged layer where it was let go. */
function applyDrop(
  drag: DragState,
  { layers, moveLayerToGroup, reorderLayers }: LayerMoves
) {
  const { dropIntoGroupId, fromRealIdx } = drag;
  const dragging = layers[fromRealIdx];
  const isGroup = dragging?.type === "group";
  if (
    dropIntoGroupId &&
    dragging &&
    !isGroup &&
    dragging.id !== dropIntoGroupId
  ) {
    moveLayerToGroup(dragging.id, dropIntoGroupId);
    return;
  }
  // The layer joins or leaves groups by the row it is dropped at, so a layer
  // dragged out of a group stays at the drop spot (B9, B47)
  const move = dropMove(layers, drag);
  if (move) {
    reorderLayers(fromRealIdx, move.toIndex, move.parentId);
  }
}

export function useLayerDrag(
  listRef: RefObject<HTMLDivElement | null>,
  isEditing: boolean
) {
  const { layers, moveLayerToGroup, reorderLayers } = useEditorStore();
  // What the rows show; the ref below is what the listeners read.
  const [shown, setShown] = useState<DragState | null>(null);
  const dragState = useRef<DragState | null>(null);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, realIdx: number) => {
      if (isEditing) {
        return;
      }
      if (e.button !== 0) {
        return;
      }
      dragState.current = {
        active: false,
        fromRealIdx: realIdx,
        startY: e.clientY,
        dropRealIdx: realIdx,
        dropPosition: "before",
        dropIntoGroupId: null,
        isOutside: false,
      };
    },
    [isEditing]
  );

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const drag = dragState.current;
      if (!drag) {
        return;
      }
      if (!drag.active && Math.abs(e.clientY - drag.startY) > 5) {
        drag.active = true;
        setShown({ ...drag });
      }
      const hit = drag.active ? hitAtY(listRef.current, e.clientY) : null;
      if (!hit) {
        return;
      }
      const intoGroupId = groupToEnter(hit, layers[drag.fromRealIdx]);
      if (
        hit.realIdx !== drag.dropRealIdx ||
        intoGroupId !== drag.dropIntoGroupId ||
        hit.position !== drag.dropPosition ||
        hit.isOutside !== drag.isOutside
      ) {
        drag.dropRealIdx = hit.realIdx;
        drag.dropPosition = hit.position;
        drag.dropIntoGroupId = intoGroupId;
        drag.isOutside = hit.isOutside;
        setShown({ ...drag });
      }
    };

    const onUp = () => {
      const drag = dragState.current;
      if (drag?.active) {
        applyDrop(drag, { layers, moveLayerToGroup, reorderLayers });
      }
      dragState.current = null;
      setShown(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [listRef, reorderLayers, moveLayerToGroup, layers]);

  return {
    draggingRealIdx: shown?.fromRealIdx ?? null,
    dropIntoGroupId: shown?.dropIntoGroupId ?? null,
    dropPosition: shown?.dropPosition ?? null,
    dropRealIdx: shown?.dropRealIdx ?? null,
    handlePointerDown,
  };
}
