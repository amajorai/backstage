// Selection maths of the overlay. The overlay window covers one display and
// works in CSS pixels; Rust speaks physical pixels (windows in desktop
// coordinates, commits relative to the display's top-left). Pure: covered
// by `__tests__/geometry.test.ts`.

import type { Rect } from "@/studio/lib/capture-native";
import type { CaptureDisplay, CaptureWindow } from "@/studio/lib/native";

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** A pointer that moved less than this (CSS px) since the press is a click. */
export const DRAG_THRESHOLD = 4;

/** The rectangle between two corners, in any order. */
export const rectFromPoints = (a: Point, b: Point): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});

/** The part of `rect` inside `bounds` (width or height 0 when outside). */
export const intersectRect = (rect: Rect, bounds: Rect): Rect => {
  const x = Math.max(rect.x, bounds.x);
  const y = Math.max(rect.y, bounds.y);
  const right = Math.min(rect.x + rect.width, bounds.x + bounds.width);
  const bottom = Math.min(rect.y + rect.height, bounds.y + bounds.height);
  return {
    x,
    y,
    width: Math.max(0, right - x),
    height: Math.max(0, bottom - y),
  };
};

export const containsPoint = (rect: Rect, point: Point): boolean =>
  point.x >= rect.x &&
  point.y >= rect.y &&
  point.x < rect.x + rect.width &&
  point.y < rect.y + rect.height;

/** True once the pointer left the click radius around the press. */
export const isDrag = (start: Point, current: Point): boolean =>
  Math.hypot(current.x - start.x, current.y - start.y) >= DRAG_THRESHOLD;

/** Where a pointer or mouse event happened, in the overlay's CSS pixels. */
export const pointOf = (event: {
  clientX: number;
  clientY: number;
}): Point => ({
  x: event.clientX,
  y: event.clientY,
});

/** The display's own box in CSS pixels, from 0,0. */
export const viewportOf = (display: CaptureDisplay, scale: number): Rect => ({
  x: 0,
  y: 0,
  width: display.width / scale,
  height: display.height / scale,
});

/**
 * CSS pixels of the overlay to whole physical pixels relative to the
 * display, kept inside the display. Edges are rounded, not the size, so two
 * selections that touch stay touching.
 */
export const toPhysicalRect = (
  rect: Rect,
  scale: number,
  display: Pick<CaptureDisplay, "width" | "height">
): Rect => {
  const left = Math.max(0, Math.round(rect.x * scale));
  const top = Math.max(0, Math.round(rect.y * scale));
  const right = Math.min(
    display.width,
    Math.round((rect.x + rect.width) * scale)
  );
  const bottom = Math.min(
    display.height,
    Math.round((rect.y + rect.height) * scale)
  );
  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
};

/** Physical pixels relative to the display to CSS pixels of the overlay. */
export const toCssRect = (rect: Rect, scale: number): Rect => ({
  x: rect.x / scale,
  y: rect.y / scale,
  width: rect.width / scale,
  height: rect.height / scale,
});

/** A window on the overlay: its id and its box in CSS px, cut to the display. */
export interface OverlayWindow {
  id: string;
  title: string;
  appName: string;
  rect: Rect;
}

/**
 * The windows that show on this display, in CSS px relative to it, cut to
 * it. Top-most first, like Rust lists them. Windows without any visible part
 * are dropped.
 */
export const windowsOnDisplay = (
  windows: readonly CaptureWindow[],
  display: CaptureDisplay,
  scale: number
): OverlayWindow[] => {
  const viewport = viewportOf(display, scale);
  const result: OverlayWindow[] = [];
  for (const win of windows) {
    const local = toCssRect(
      {
        x: win.x - display.x,
        y: win.y - display.y,
        width: win.width,
        height: win.height,
      },
      scale
    );
    const visible = intersectRect(local, viewport);
    if (visible.width >= 1 && visible.height >= 1) {
      result.push({
        id: win.id,
        title: win.title,
        appName: win.appName,
        rect: visible,
      });
    }
  }
  return result;
};

/** The top-most window under the point, or null over the bare desktop. */
export const windowAt = (
  windows: readonly OverlayWindow[],
  point: Point
): OverlayWindow | null =>
  windows.find((win) => containsPoint(win.rect, point)) ?? null;

/** "1280 × 720", in physical pixels. */
export const sizeLabel = (size: Size): string =>
  `${Math.round(size.width)} × ${Math.round(size.height)}`;

/** Gap between the cursor and the loupe, CSS px. */
const LOUPE_GAP = 20;

/**
 * Where a box of `size` goes next to the cursor: below right, flipped to the
 * other side near the right or bottom edge, always inside the viewport.
 */
export const placeNearCursor = (
  cursor: Point,
  size: Size,
  viewport: Size
): Point => {
  let x = cursor.x + LOUPE_GAP;
  let y = cursor.y + LOUPE_GAP;
  if (x + size.width > viewport.width) {
    x = cursor.x - LOUPE_GAP - size.width;
  }
  if (y + size.height > viewport.height) {
    y = cursor.y - LOUPE_GAP - size.height;
  }
  return {
    x: Math.min(Math.max(0, x), Math.max(0, viewport.width - size.width)),
    y: Math.min(Math.max(0, y), Math.max(0, viewport.height - size.height)),
  };
};

/**
 * Where the button bar of an area goes: centred below it, above it when
 * there is no room below, inside its bottom edge when neither fits.
 */
export const toolbarPosition = (
  selection: Rect,
  bar: Size,
  viewport: Size
): Point => {
  const gap = 12;
  const below = selection.y + selection.height + gap;
  const above = selection.y - gap - bar.height;
  let y = selection.y + selection.height - gap - bar.height;
  if (below + bar.height <= viewport.height) {
    y = below;
  } else if (above >= 0) {
    y = above;
  }
  const x = selection.x + selection.width / 2 - bar.width / 2;
  return {
    x: Math.min(Math.max(0, x), Math.max(0, viewport.width - bar.width)),
    y: Math.min(Math.max(0, y), Math.max(0, viewport.height - bar.height)),
  };
};

/**
 * Where the size label of a selection goes: just above its top-left corner,
 * inside it when there is no room above, always inside the viewport.
 */
export const labelPosition = (
  selection: Rect,
  label: Size,
  viewport: Size
): Point => {
  const gap = 8;
  const above = selection.y - label.height - gap;
  const y = above >= 0 ? above : selection.y + gap;
  return {
    x: Math.min(
      Math.max(0, selection.x),
      Math.max(0, viewport.width - label.width)
    ),
    y: Math.min(Math.max(0, y), Math.max(0, viewport.height - label.height)),
  };
};
