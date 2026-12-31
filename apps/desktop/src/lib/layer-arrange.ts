/**
 * Align, distribute and nudge maths for the selected layers, built on the
 * visual boxes of layer-geometry.ts.
 *
 * Pure functions only (no store, no Konva): the store actions and the Position
 * panel both call these, so a button and a nudge key agree to the pixel.
 */
import { withGroupLocks } from "@/lib/group-locks";
import {
  getGroupDescendants,
  getStackLayerBounds,
  type Point,
  type Rect,
  type TextMeasure,
  unionRects,
} from "@/lib/layer-geometry";
import type { Layer } from "@/stores/use-editor-store";

export type AlignEdge =
  | "left"
  | "center"
  | "right"
  | "top"
  | "middle"
  | "bottom";
export type DistributeAxis = "horizontal" | "vertical";
/** "spacing": equal gaps between boxes. "centers": equal steps between centres. */
export type DistributeMode = "spacing" | "centers";

const MIN_DISTRIBUTE_COUNT = 3;
const EPSILON = 1e-9;

// ── Align and distribute maths ───────────────────────────────────────────────

/** Offset that aligns `box` to `target` on one edge or centre line. */
export const alignDelta = (box: Rect, target: Rect, edge: AlignEdge): Point => {
  switch (edge) {
    case "left":
      return { x: target.x - box.x, y: 0 };
    case "center":
      return {
        x: target.x + target.width / 2 - (box.x + box.width / 2),
        y: 0,
      };
    case "right":
      return { x: target.x + target.width - (box.x + box.width), y: 0 };
    case "top":
      return { x: 0, y: target.y - box.y };
    case "middle":
      return {
        x: 0,
        y: target.y + target.height / 2 - (box.y + box.height / 2),
      };
    default:
      return { x: 0, y: target.y + target.height - (box.y + box.height) };
  }
};

/**
 * Offsets (same order as `boxes`) that distribute three or more boxes along
 * one axis. The outermost boxes (by centre) stay put. Fewer than three boxes
 * give zero offsets.
 */
export const distributeDeltas = (
  boxes: readonly Rect[],
  axis: DistributeAxis,
  mode: DistributeMode
): Point[] => {
  const deltas: Point[] = boxes.map(() => ({ x: 0, y: 0 }));
  if (boxes.length < MIN_DISTRIBUTE_COUNT) {
    return deltas;
  }
  const horizontal = axis === "horizontal";
  const start = (r: Rect): number => (horizontal ? r.x : r.y);
  const size = (r: Rect): number => (horizontal ? r.width : r.height);
  const centre = (r: Rect): number => start(r) + size(r) / 2;
  const order = boxes
    .map((_, i) => i)
    .sort((a, b) => centre(boxes[a]) - centre(boxes[b]) || a - b);
  const first = boxes[order[0]];
  const last = boxes[order.at(-1) ?? 0];
  const steps = order.length - 1;

  const setDelta = (index: number, d: number): void => {
    deltas[index] = horizontal ? { x: d, y: 0 } : { x: 0, y: d };
  };

  if (mode === "centers") {
    const c0 = centre(first);
    const step = (centre(last) - c0) / steps;
    for (const [k, boxIndex] of order.entries()) {
      setDelta(boxIndex, c0 + step * k - centre(boxes[boxIndex]));
    }
    return deltas;
  }

  const span = start(last) + size(last) - start(first);
  let total = 0;
  for (const r of boxes) {
    total += size(r);
  }
  const gap = (span - total) / steps;
  let cursor = start(first);
  for (const boxIndex of order) {
    const box = boxes[boxIndex];
    setDelta(boxIndex, cursor - start(box));
    cursor += size(box) + gap;
  }
  return deltas;
};

// ── Selection plans (what the store actions apply) ───────────────────────────

/**
 * One thing that moves as a whole: a plain layer, or a group header with all
 * its descendants. `moveIds` are the layers whose x/y change (locked layers
 * and group headers are never moved; a locked unit still counts as a
 * reference for the selection box).
 */
export interface ArrangeUnit {
  id: string;
  bounds: Rect | null;
  moveIds: string[];
}

const hasSelectedAncestor = (
  layer: Layer,
  byId: ReadonlyMap<string, Layer>,
  selected: ReadonlySet<string>
): boolean => {
  let parentId = layer.groupId;
  const seen = new Set<string>();
  while (parentId && !seen.has(parentId)) {
    if (selected.has(parentId)) {
      return true;
    }
    seen.add(parentId);
    parentId = byId.get(parentId)?.groupId;
  }
  return false;
};

/** Layers that move when this unit moves (nothing for a locked unit). */
const unitMoveIds = (layers: readonly Layer[], layer: Layer): string[] => {
  if (layer.locked) {
    return [];
  }
  if (layer.type !== "group") {
    return [layer.id];
  }
  return getGroupDescendants(layers, layer.id)
    .filter((l) => l.type !== "group" && !l.locked)
    .map((l) => l.id);
};

/** Top-level selected layers: a layer inside a selected group is skipped. */
const selectedTopLevel = (
  layers: readonly Layer[],
  selectedIds: readonly string[]
): Layer[] => {
  const selected = new Set(selectedIds);
  const byId = new Map(layers.map((l) => [l.id, l]));
  return layers.filter(
    (l) => selected.has(l.id) && !hasSelectedAncestor(l, byId, selected)
  );
};

/** Selected layers as movable units, in stack order, without double counting. */
export const getArrangeUnits = (
  layers: readonly Layer[],
  selectedIds: readonly string[],
  measure?: TextMeasure
): ArrangeUnit[] => {
  const stack = withGroupLocks(layers);
  return selectedTopLevel(stack, selectedIds).map((layer) => ({
    id: layer.id,
    bounds: getStackLayerBounds(stack, layer, measure),
    moveIds: unitMoveIds(stack, layer),
  }));
};

/** New x/y per layer id. Only layers that really move are listed. */
export type LayerMoves = Map<string, Point>;

const addUnitMove = (
  moves: LayerMoves,
  byId: ReadonlyMap<string, Layer>,
  unit: ArrangeUnit,
  delta: Point
): void => {
  if (Math.abs(delta.x) < EPSILON && Math.abs(delta.y) < EPSILON) {
    return;
  }
  for (const id of unit.moveIds) {
    const layer = byId.get(id);
    if (layer) {
      moves.set(id, { x: layer.x + delta.x, y: layer.y + delta.y });
    }
  }
};

/** Union box of the selection (locked and group units included). */
export const getSelectionBounds = (
  layers: readonly Layer[],
  selectedIds: readonly string[],
  measure?: TextMeasure
): Rect | null => {
  const boxes: Rect[] = [];
  for (const unit of getArrangeUnits(layers, selectedIds, measure)) {
    if (unit.bounds) {
      boxes.push(unit.bounds);
    }
  }
  return unionRects(boxes);
};

/**
 * Align the selection. Two or more units align to the selection box; a single
 * unit aligns to the canvas (Canva's "Position > Align to page").
 */
export const planAlign = (
  layers: readonly Layer[],
  selectedIds: readonly string[],
  edges: readonly AlignEdge[],
  canvas: { width: number; height: number },
  measure?: TextMeasure
): LayerMoves => {
  const moves: LayerMoves = new Map();
  const units = getArrangeUnits(layers, selectedIds, measure).filter(
    (u): u is ArrangeUnit & { bounds: Rect } => u.bounds !== null
  );
  if (units.length === 0) {
    return moves;
  }
  const target =
    units.length === 1
      ? { x: 0, y: 0, width: canvas.width, height: canvas.height }
      : unionRects(units.map((u) => u.bounds));
  if (!target) {
    return moves;
  }
  const byId = new Map(layers.map((l) => [l.id, l]));
  for (const unit of units) {
    const delta = { x: 0, y: 0 };
    for (const edge of edges) {
      const d = alignDelta(unit.bounds, target, edge);
      delta.x += d.x;
      delta.y += d.y;
    }
    addUnitMove(moves, byId, unit, delta);
  }
  return moves;
};

/** Distribute three or more units along an axis. */
export const planDistribute = (
  layers: readonly Layer[],
  selectedIds: readonly string[],
  axis: DistributeAxis,
  mode: DistributeMode,
  measure?: TextMeasure
): LayerMoves => {
  const moves: LayerMoves = new Map();
  const units = getArrangeUnits(layers, selectedIds, measure).filter(
    (u): u is ArrangeUnit & { bounds: Rect } => u.bounds !== null
  );
  const deltas = distributeDeltas(
    units.map((u) => u.bounds),
    axis,
    mode
  );
  const byId = new Map(layers.map((l) => [l.id, l]));
  for (const [i, unit] of units.entries()) {
    addUnitMove(moves, byId, unit, deltas[i]);
  }
  return moves;
};

/** Move the selection by (dx, dy): nudge keys and the multi-select X/Y. */
export const planTranslate = (
  layers: readonly Layer[],
  selectedIds: readonly string[],
  dx: number,
  dy: number
): LayerMoves => {
  const moves: LayerMoves = new Map();
  const stack = withGroupLocks(layers);
  const byId = new Map(stack.map((l) => [l.id, l]));
  // Bounds are not needed to translate, so nothing is measured
  for (const layer of selectedTopLevel(stack, selectedIds)) {
    const unit = {
      id: layer.id,
      bounds: null,
      moveIds: unitMoveIds(stack, layer),
    };
    addUnitMove(moves, byId, unit, { x: dx, y: dy });
  }
  return moves;
};

/** Number of units the selection has (distribute needs three). */
export const countArrangeUnits = (
  layers: readonly Layer[],
  selectedIds: readonly string[]
): number => selectedTopLevel(layers, selectedIds).length;

export const MIN_UNITS_TO_DISTRIBUTE = MIN_DISTRIBUTE_COUNT;
