// Editing a recording area after the first drag: move it, pull one of its
// eight handles, nudge it with the arrow keys. All in the overlay's CSS
// pixels, always inside the display and never below the smallest size. Pure:
// covered by `__tests__/area-edit.test.ts`.

import type { Point, Size } from "@/capture/overlay/geometry";
import type { Rect } from "@/studio/lib/capture-native";

export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/** Every handle, corners first (they win where two overlap on a tiny area). */
export const HANDLES: readonly Handle[] = [
  "nw",
  "ne",
  "sw",
  "se",
  "n",
  "s",
  "w",
  "e",
];

/** What a press on the area grabbed. */
export type Grab = Handle | "move";

/** CSS cursor for a grab. */
export const GRAB_CURSOR: Record<Grab, string> = {
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
  nw: "nwse-resize",
  se: "nwse-resize",
  move: "move",
};

/** Where a handle sits along one side: 0 at the start, 1 at the end. */
const along = (handle: Handle, start: string, end: string): number => {
  if (handle.includes(start)) {
    return 0;
  }
  return handle.includes(end) ? 1 : 0.5;
};

/** Centre of a handle on the area's edge. */
export const handlePoint = (rect: Rect, handle: Handle): Point => ({
  x: rect.x + rect.width * along(handle, "w", "e"),
  y: rect.y + rect.height * along(handle, "n", "s"),
});

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), Math.max(min, max));

/** Moves a whole area by `delta`, stopping at the viewport's edges. */
export const moveRect = (rect: Rect, delta: Point, viewport: Size): Rect => ({
  ...rect,
  x: clamp(rect.x + delta.x, 0, viewport.width - rect.width),
  y: clamp(rect.y + delta.y, 0, viewport.height - rect.height),
});

/**
 * The area after pulling `handle` by `delta` from where the drag began
 * (`start`). The opposite edge stays put; an edge stops at the viewport and
 * `minSide` away from the opposite edge (no flipping through).
 */
export const resizeRect = (
  start: Rect,
  handle: Handle,
  delta: Point,
  viewport: Size,
  minSide: number
): Rect => {
  let left = start.x;
  let top = start.y;
  let right = start.x + start.width;
  let bottom = start.y + start.height;
  if (handle.includes("w")) {
    left = clamp(left + delta.x, 0, right - minSide);
  }
  if (handle.includes("e")) {
    right = clamp(right + delta.x, left + minSide, viewport.width);
  }
  if (handle.includes("n")) {
    top = clamp(top + delta.y, 0, bottom - minSide);
  }
  if (handle.includes("s")) {
    bottom = clamp(bottom + delta.y, top + minSide, viewport.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
};

/** Applies a drag of `grab` by `delta` to the area it started on. */
export const dragArea = (
  start: Rect,
  grab: Grab,
  delta: Point,
  viewport: Size,
  minSide: number
): Rect =>
  grab === "move"
    ? moveRect(start, delta, viewport)
    : resizeRect(start, grab, delta, viewport, minSide);

const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

/**
 * Arrow keys: move the area by one pixel, ten with Shift. With Alt the
 * right or bottom edge moves instead, so the size changes. Returns null for
 * other keys.
 */
export const nudgeArea = (
  rect: Rect,
  key: string,
  modifiers: { shiftKey: boolean; altKey: boolean },
  viewport: Size,
  minSide: number
): Rect | null => {
  const direction = ARROWS[key];
  if (!direction) {
    return null;
  }
  const step = modifiers.shiftKey ? 10 : 1;
  const delta = { x: direction.x * step, y: direction.y * step };
  if (modifiers.altKey) {
    const handle: Handle = direction.x === 0 ? "s" : "e";
    return resizeRect(rect, handle, delta, viewport, minSide);
  }
  return moveRect(rect, delta, viewport);
};

/** The shapes the picker offers; `value` is width divided by height. */
export const AREA_RATIOS = [
  { label: "16:9", value: 16 / 9 },
  { label: "9:16", value: 9 / 16 },
  { label: "4:3", value: 4 / 3 },
  { label: "1:1", value: 1 },
] as const;

/** Whether the area has this shape, give or take a rounded pixel. */
export const hasRatio = (rect: Rect, ratio: number): boolean =>
  Math.abs(rect.width / rect.height / ratio - 1) < 0.01;

/**
 * The area in another shape: about as large as before, around the same
 * centre, made smaller where the display ends.
 */
export const fitRatio = (
  rect: Rect,
  ratio: number,
  viewport: Size,
  minSide: number
): Rect => {
  const wide = Math.sqrt(rect.width * rect.height * ratio);
  const smallest = Math.max(minSide, minSide * ratio);
  const largest = Math.min(viewport.width, viewport.height * ratio);
  const width = Math.min(Math.max(wide, smallest), largest);
  const height = width / ratio;
  const x = rect.x + (rect.width - width) / 2;
  const y = rect.y + (rect.height - height) / 2;
  return {
    x: clamp(x, 0, viewport.width - width),
    y: clamp(y, 0, viewport.height - height),
    width,
    height,
  };
};

/** An area at least `minSide` on each side, grown around its centre and kept inside. */
export const ensureMinSize = (
  rect: Rect,
  minSide: number,
  viewport: Size
): Rect => {
  const width = Math.min(Math.max(rect.width, minSide), viewport.width);
  const height = Math.min(Math.max(rect.height, minSide), viewport.height);
  const x = rect.x - (width - rect.width) / 2;
  const y = rect.y - (height - rect.height) / 2;
  return {
    x: clamp(x, 0, viewport.width - width),
    y: clamp(y, 0, viewport.height - height),
    width,
    height,
  };
};
