/**
 * What a canvas drag writes back to the store when it ends (B39), and the
 * one place that turns a finished drag into an undo step.
 *
 * Shapes are draggable while they are not selected (press and drag), so the
 * dragged node is not always one of the transformer's nodes. The dragged node
 * is therefore always committed; the transformer's nodes are committed too
 * when the dragged node is one of them, because then they moved together.
 */

export interface NodePosition {
  id: string;
  x: number;
  y: number;
}

export type PositionUpdates = Record<string, { x: number; y: number }>;

export const dragEndPositions = (
  dragged: NodePosition,
  selectedNodes: readonly NodePosition[]
): PositionUpdates => {
  const updates: PositionUpdates = {};
  const movedWithSelection = selectedNodes.some((n) => n.id === dragged.id);
  if (movedWithSelection) {
    for (const node of selectedNodes) {
      updates[node.id] = { x: node.x, y: node.y };
    }
  }
  updates[dragged.id] = { x: dragged.x, y: dragged.y };
  return updates;
};

/**
 * The selected layers a drag or the handles may change. The canvas moves and
 * resizes the Konva nodes itself, so a locked layer must not be among them.
 */
export const movableIds = (
  layers: readonly { id: string; locked: boolean }[],
  activeLayerIds: readonly string[]
): string[] => {
  const locked = new Set(layers.filter((l) => l.locked).map((l) => l.id));
  return activeLayerIds.filter((id) => !locked.has(id));
};

/** The part of an editor store a finished move writes to. */
export interface MoveCommitStore {
  layers: readonly NodePosition[];
  pushHistory: (label?: string) => void;
  updateLayersMap: (updates: PositionUpdates) => void;
}

/** The entries of `updates` that put a layer somewhere other than where it is. */
export const movedPositions = (
  layers: readonly NodePosition[],
  updates: PositionUpdates
): PositionUpdates => {
  const moved: PositionUpdates = {};
  for (const [id, pos] of Object.entries(updates)) {
    const layer = layers.find((l) => l.id === id);
    if (layer && (layer.x !== pos.x || layer.y !== pos.y)) {
      moved[id] = pos;
    }
  }
  return moved;
};

/**
 * Writes a finished canvas move to the store as one "Move" undo step.
 *
 * The canvas moves Konva nodes during a drag and leaves the store alone, so
 * the store still holds the positions from before the drag. A press and
 * release with no movement (a plain click on a selected layer) therefore
 * finds nothing moved and adds no undo step, which keeps a freshly opened
 * project from showing as unsaved. Returns whether a step was added.
 */
export const commitMove = (
  store: MoveCommitStore,
  updates: PositionUpdates
): boolean => {
  const moved = movedPositions(store.layers, updates);
  if (Object.keys(moved).length === 0) {
    return false;
  }
  store.pushHistory("Move");
  store.updateLayersMap(moved);
  return true;
};
