// Where a dragged or resized layer snaps to on the canvas, and the guide
// lines that show it.
import type { Size } from "@/lib/export-options";
import type { Guides } from "@/stores/editor-store/types";
import type { Layer } from "@/stores/use-editor-store";

/** How close an edge must be to snap, in screen pixels. */
export const SNAP_THRESHOLD = 20;
/** The smallest size a layer can be resized to. */
export const MIN_LAYER_SIZE = 10;
/** Edges that moved less than this did not move. */
const EDGE_EPSILON = 0.01;
/** Side ratios closer than this are the same. */
const RATIO_EPSILON = 0.001;
/** Rotations (in radians) below this count as none. */
const ROTATION_EPSILON = 0.02;

export interface Box {
  height: number;
  width: number;
  x: number;
  y: number;
}

/** A box as Konva's transformer gives it, with its rotation in radians. */
export interface RotatedBox extends Box {
  rotation: number;
}

export interface SnapGuideLine {
  end: number;
  /** x of a vertical line, y of a horizontal one. */
  pos: number;
  start: number;
}

export interface SnapGuides {
  horizontal: SnapGuideLine[];
  vertical: SnapGuideLine[];
}

export const NO_SNAP_GUIDES: SnapGuides = { horizontal: [], vertical: [] };

/** A line to snap to, and how far the thing it belongs to reaches along it. */
interface SnapTarget {
  end: number;
  pos: number;
  start: number;
}

/** `v`: lines with an x position. `h`: lines with a y position. */
export interface SnapTargets {
  h: SnapTarget[];
  v: SnapTarget[];
}

export interface SnapScene {
  activeLayerIds: readonly string[];
  layers: readonly Layer[];
  size: Size;
  userGuides: Guides;
}

interface Range {
  end: number;
  start: number;
}

/** A layer's own size; a text's height is only known once it is drawn. */
export function layerSize(layer: Layer): Size {
  if (layer.type === "group") {
    return { height: 0, width: 0 };
  }
  if (layer.type === "text") {
    return { height: 0, width: layer.width ?? 300 };
  }
  return { height: layer.height, width: layer.width };
}

const linesOf = ({ end, start }: Range): number[] => [
  start,
  end,
  (start + end) / 2,
];

/** The canvas, the user's guides and every other visible layer. */
export function snapTargets({
  activeLayerIds,
  layers,
  size,
  userGuides,
}: SnapScene): SnapTargets {
  const { height, width } = size;
  const v = [0, width, width / 2, ...userGuides.v].map((pos) => ({
    end: height,
    pos,
    start: 0,
  }));
  const h = [0, height, height / 2, ...userGuides.h].map((pos) => ({
    end: width,
    pos,
    start: 0,
  }));
  const active = new Set(activeLayerIds);
  for (const layer of layers) {
    if (active.has(layer.id) || !layer.visible) {
      continue;
    }
    const own = layerSize(layer);
    const across = { end: layer.x + own.width * layer.scaleX, start: layer.x };
    const down = { end: layer.y + own.height * layer.scaleY, start: layer.y };
    v.push(...linesOf(across).map((pos) => ({ ...down, pos })));
    h.push(...linesOf(down).map((pos) => ({ ...across, pos })));
  }
  return { h, v };
}

/** The point closest to `value`, or null when none is near enough. */
function closest(
  value: number,
  points: readonly number[],
  threshold: number
): number | null {
  let best = threshold;
  let found: number | null = null;
  for (const point of points) {
    const distance = Math.abs(value - point);
    if (distance < best) {
      best = distance;
      found = point;
    }
  }
  return found;
}

/** `value`, or the target near it. */
export function snapPosition(
  value: number,
  targets: readonly { pos: number }[],
  threshold: number
): number {
  return (
    closest(
      value,
      targets.map((target) => target.pos),
      threshold
    ) ?? value
  );
}

/** Snaps one direction of a moved box: how far to move, and the guide. */
function snapMovedRange(
  range: Range,
  across: Range,
  targets: readonly SnapTarget[],
  threshold: number
): { delta: number; guides: SnapGuideLine[] } {
  let best = threshold;
  let delta = 0;
  let guides: SnapGuideLine[] = [];
  for (const target of targets) {
    for (const line of linesOf(range)) {
      const distance = Math.abs(target.pos - line);
      if (distance < best) {
        best = distance;
        delta = target.pos - line;
        guides = [
          {
            end: Math.max(across.end, target.end),
            pos: target.pos,
            start: Math.min(across.start, target.start),
          },
        ];
      }
    }
  }
  return { delta, guides };
}

export interface MoveSnap {
  dx: number;
  dy: number;
  guides: SnapGuides;
}

/** How far a moved box has to go to line up with something near it. */
export function snapMovedBox(
  box: Box,
  targets: SnapTargets,
  threshold: number
): MoveSnap {
  const across = { end: box.x + box.width, start: box.x };
  const down = { end: box.y + box.height, start: box.y };
  const x = snapMovedRange(across, down, targets.v, threshold);
  const y = snapMovedRange(down, across, targets.h, threshold);
  return {
    dx: x.delta,
    dy: y.delta,
    guides: { horizontal: y.guides, vertical: x.guides },
  };
}

interface EdgeSnap {
  isFromCenter: boolean;
  points: readonly number[];
  threshold: number;
}

/** Snaps the edge that moved; the other one stays, or mirrors it. */
function snapResizedRange(
  before: Range,
  after: Range,
  { isFromCenter, points, threshold }: EdgeSnap
): Range {
  if (Math.abs(after.start - before.start) > EDGE_EPSILON) {
    const start = closest(after.start, points, threshold);
    if (start !== null) {
      const mirrored = after.end - (start - after.start);
      return { end: isFromCenter ? mirrored : after.end, start };
    }
  }
  if (Math.abs(after.end - before.end) > EDGE_EPSILON) {
    const end = closest(after.end, points, threshold);
    if (end !== null) {
      const mirrored = after.start - (end - after.end);
      return { end, start: isFromCenter ? mirrored : after.start };
    }
  }
  return after;
}

const sizeOf = ({ end, start }: Range): number => end - start;

/** The range with another size, keeping the edge (or centre) that stood still. */
function withSize(
  range: Range,
  before: Range,
  size: number,
  isFromCenter: boolean
): Range {
  if (isFromCenter) {
    const center = (range.start + range.end) / 2;
    return { end: center + size / 2, start: center - size / 2 };
  }
  return Math.abs(range.start - before.start) > EDGE_EPSILON
    ? { end: range.end, start: range.end - size }
    : { end: range.start + size, start: range.start };
}

const isRotated = (rotation: number): boolean =>
  Math.abs(Math.sin(rotation)) > ROTATION_EPSILON || Math.cos(rotation) < 0;

export interface ResizeSnap {
  isFromCenter: boolean;
  minWidth: number;
  /** Where to snap to, in the same units as the boxes. */
  points: { h: readonly number[]; v: readonly number[] };
  threshold: number;
}

/**
 * The box a resize ends at: the moved edges snap to what is near them, and a
 * resize that kept its side ratio still does. Too small: the box stays.
 */
export function snapResizedBox(
  oldBox: RotatedBox,
  newBox: RotatedBox,
  { isFromCenter, minWidth, points, threshold }: ResizeSnap
): RotatedBox {
  if (newBox.width < minWidth || newBox.height < MIN_LAYER_SIZE) {
    return oldBox;
  }
  const isResized =
    Math.abs(newBox.width - oldBox.width) > 0.5 ||
    Math.abs(newBox.height - oldBox.height) > 0.5;
  // The edges of a rotated box run along no guide
  if (!isResized || isRotated(newBox.rotation)) {
    return newBox;
  }

  const oldX = { end: oldBox.x + oldBox.width, start: oldBox.x };
  const oldY = { end: oldBox.y + oldBox.height, start: oldBox.y };
  const edge = { isFromCenter, threshold };
  let x = snapResizedRange(
    oldX,
    { end: newBox.x + newBox.width, start: newBox.x },
    { ...edge, points: points.v }
  );
  let y = snapResizedRange(
    oldY,
    { end: newBox.y + newBox.height, start: newBox.y },
    { ...edge, points: points.h }
  );

  const ratio = oldBox.width / oldBox.height;
  if (Math.abs(newBox.width / newBox.height - ratio) < RATIO_EPSILON) {
    const byWidth =
      Math.abs(sizeOf(x) - newBox.width) >= Math.abs(sizeOf(y) - newBox.height);
    if (byWidth) {
      y = withSize(y, oldY, sizeOf(x) / ratio, isFromCenter);
    } else {
      x = withSize(x, oldX, sizeOf(y) * ratio, isFromCenter);
    }
  }

  if (sizeOf(x) < minWidth || sizeOf(y) < MIN_LAYER_SIZE) {
    return oldBox;
  }
  return {
    height: sizeOf(y),
    rotation: newBox.rotation,
    width: sizeOf(x),
    x: x.start,
    y: y.start,
  };
}
