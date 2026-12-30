// Moving layers with the mouse. Konva moves the nodes; the layers get their
// new place when the drag ends.
import type Konva from "konva";
import { useRef } from "react";
import {
  boundsOf,
  isOverLayer,
  layerNode,
  layerNodes,
} from "@/components/editor/konva-canvas/stage-nodes";
import type {
  Gesture,
  StageRefs,
  StageView,
} from "@/components/editor/konva-canvas/stage-view";
import {
  type MoveSnap,
  NO_SNAP_GUIDES,
  SNAP_THRESHOLD,
  type SnapGuides,
  snapMovedBox,
  snapTargets,
} from "@/lib/canvas-snap";
import {
  commitMove,
  dragEndPositions,
  type NodePosition,
} from "@/lib/drag-commit";
import type { Point } from "@/lib/paint-stroke";
import { useEditorStoreApi } from "@/stores/editor-store-context";
import type { EditorState } from "@/stores/use-editor-store";

/** How far the mouse goes before a press is a drag, in screen pixels. */
const DRAG_DISTANCE = 3;

type NodeDragEvent = Konva.KonvaEventObject<DragEvent>;

/** A node, and where it was before the drag. */
interface Moving {
  from: Point;
  node: Konva.Node;
}

const movingFrom = (node: Konva.Node): Moving => ({
  from: node.position(),
  node,
});

const moveBy = ({ from, node }: Moving, dx: number, dy: number) =>
  node.position({ x: from.x + dx, y: from.y + dy });

const placeOf = (node: Konva.Node): NodePosition => ({
  id: node.id(),
  ...node.position(),
});

/** What is selected and may be moved. */
const movableIds = ({ activeLayerIds, layers }: EditorState): string[] =>
  activeLayerIds.filter((id) => !layers.find((l) => l.id === id)?.locked);

/** Konva makes the pressed layer ready to drag; this takes that back. */
function cancelDrag(node: Konva.Node | undefined) {
  if (node?.draggable()) {
    node.draggable(false);
    node.draggable(true);
  }
}

export function useLayerDrag(
  view: StageView,
  refs: StageRefs,
  showGuides: (guides: SnapGuides) => void
) {
  const store = useEditorStoreApi();
  /** The dragged layer, and the ones selected with it. */
  const dragRef = useRef<{ leader: Moving; others: Moving[] } | null>(null);

  const snap = (node: Konva.Node): MoveSnap => {
    const { activeLayerIds, layers, userGuides } = store.getState();
    const targets = snapTargets({
      activeLayerIds: [...activeLayerIds, node.id()],
      layers,
      size: view,
      userGuides,
    });
    const threshold = SNAP_THRESHOLD * view.screenInv;
    return snapMovedBox(boundsOf([node]), targets, threshold);
  };

  const onDragStart = ({ target }: NodeDragEvent) => {
    // Konva also starts a drag for each layer selected with the first one
    if (dragRef.current?.leader.node.isDragging()) {
      return;
    }
    const selected = refs.transformer.current?.nodes() ?? [];
    const others = selected.includes(target)
      ? selected.filter((node) => node !== target)
      : [];
    dragRef.current = {
      leader: movingFrom(target),
      others: others.map(movingFrom),
    };
  };

  const onDragMove = ({ target }: NodeDragEvent) => {
    if (!dragRef.current) {
      return;
    }
    const { leader, others } = dragRef.current;
    if (target === leader.node) {
      const { dx, dy, guides } = snap(target);
      target.position({ x: target.x() + dx, y: target.y() + dy });
      showGuides(guides);
    }
    // The others stay where they are next to the dragged one
    const dx = leader.node.x() - leader.from.x;
    const dy = leader.node.y() - leader.from.y;
    for (const other of others) {
      moveBy(other, dx, dy);
    }
  };

  const onDragEnd = ({ target }: NodeDragEvent, layerId: string) => {
    showGuides(NO_SNAP_GUIDES);
    const dragged = layerNode(refs, layerId) ?? target;
    const selected = refs.transformer.current?.nodes() ?? [];
    commitMove(
      store.getState(),
      dragEndPositions(
        { ...placeOf(dragged), id: layerId },
        selected.map(placeOf)
      )
    );
    dragRef.current = null;
  };

  /** Whether a selected layer is at the point, maybe below another one. */
  const isUnder = (point: Point): boolean =>
    isOverLayer(refs, movableIds(store.getState()), point);

  /** Drags the selected layers from below the layer that was pressed. */
  const startUnder = (
    point: Point,
    pressedId: string | null
  ): Gesture | null => {
    if (!isUnder(point)) {
      return null;
    }
    if (pressedId) {
      cancelDrag(layerNode(refs, pressedId));
    }
    const moving = layerNodes(refs, movableIds(store.getState())).map(
      movingFrom
    );
    let hasMoved = false;
    const moveAll = (dx: number, dy: number) => {
      for (const one of moving) {
        moveBy(one, dx, dy);
      }
    };
    return {
      end: () => {
        showGuides(NO_SNAP_GUIDES);
        if (hasMoved) {
          const places = moving.map(({ node }) => [node.id(), node.position()]);
          commitMove(store.getState(), Object.fromEntries(places));
        }
        return hasMoved;
      },
      move: (to) => {
        const dx = to.x - point.x;
        const dy = to.y - point.y;
        hasMoved ||= Math.hypot(dx, dy) >= DRAG_DISTANCE * view.screenInv;
        const first = moving[0];
        if (!(hasMoved && first)) {
          return;
        }
        moveAll(dx, dy);
        const snapped = snap(first.node);
        moveAll(dx + snapped.dx, dy + snapped.dy);
        showGuides(snapped.guides);
      },
    };
  };

  return { isUnder, onDragEnd, onDragMove, onDragStart, startUnder };
}
