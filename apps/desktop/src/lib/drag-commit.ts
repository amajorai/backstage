/**
 * What a canvas drag writes back to the store when it ends (B39).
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
