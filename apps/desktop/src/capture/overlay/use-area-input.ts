// Pointer and keyboard editing of the record area (`RecordAreaSelect`):
// draw it, click a window to take its box, move it, pull its handles, nudge
// it with the arrows.

import { type PointerEvent, useEffect, useRef, useState } from "react";
import { isHeldKey } from "@/capture/held-key";
import {
  dragArea,
  ensureMinSize,
  type Grab,
  nudgeArea,
} from "@/capture/overlay/area-edit";
import {
  intersectRect,
  isDrag,
  type OverlayWindow,
  type Point,
  pointOf,
  rectFromPoints,
  windowAt,
} from "@/capture/overlay/geometry";
import type { Rect } from "@/studio/lib/capture-native";

/** A press on the overlay: drawing a new area, or moving or resizing it. */
export interface AreaDrag {
  grab: Grab | "draw";
  from: Point;
  startRect: Rect | null;
}

interface AreaPointerOptions {
  rect: Rect | null;
  setRect: (rect: Rect) => void;
  viewport: Rect;
  /** Smallest side of the area, in CSS px. */
  minSide: number;
  windows: readonly OverlayWindow[];
}

/**
 * The press, move and release of the area surface. A press on a handle or
 * inside the area (their `data-grab`) edits it; elsewhere it draws a new
 * one, and a click without a drag takes the window under the pointer.
 */
export const useAreaPointer = ({
  rect,
  setRect,
  viewport,
  minSide,
  windows,
}: AreaPointerOptions) => {
  const [cursor, setCursor] = useState<Point | null>(null);
  const [drag, setDrag] = useState<AreaDrag | null>(null);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) {
      return;
    }
    const grab = (event.target as HTMLElement).dataset.grab as Grab | undefined;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ grab: grab ?? "draw", from: pointOf(event), startRect: rect });
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const point = pointOf(event);
    setCursor(point);
    if (!drag) {
      return;
    }
    if (drag.grab === "draw") {
      if (isDrag(drag.from, point)) {
        setRect(intersectRect(rectFromPoints(drag.from, point), viewport));
      }
      return;
    }
    if (drag.startRect) {
      const delta = { x: point.x - drag.from.x, y: point.y - drag.from.y };
      setRect(dragArea(drag.startRect, drag.grab, delta, viewport, minSide));
    }
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>): void => {
    if (!drag) {
      return;
    }
    const point = pointOf(event);
    if (drag.grab === "draw" && !isDrag(drag.from, point)) {
      const picked = windowAt(windows, point);
      if (picked) {
        setRect(ensureMinSize(picked.rect, minSide, viewport));
      }
    } else if (rect) {
      setRect(ensureMinSize(rect, minSide, viewport));
    }
    setDrag(null);
  };

  return { cursor, drag, onPointerDown, onPointerMove, onPointerUp };
};

interface AreaKeysOptions {
  /** False once the take started or the overlay was cancelled. */
  active: boolean;
  rect: Rect | null;
  setRect: (rect: Rect) => void;
  viewport: Rect;
  minSide: number;
  onCancel: () => void;
  onRecord: () => void;
}

/** Esc cancels, Enter records, the arrows nudge the area (`nudgeArea`). */
export const useAreaKeys = (options: AreaKeysOptions): void => {
  const keysRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keysRef.current = (event) => {
    const { active, rect, viewport, minSide } = options;
    if (!active) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      options.onCancel();
    } else if (event.key === "Enter" && !isHeldKey(event)) {
      event.preventDefault();
      options.onRecord();
    } else if (rect) {
      const next = nudgeArea(rect, event.key, event, viewport, minSide);
      if (next) {
        event.preventDefault();
        options.setRect(next);
      }
    }
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => keysRef.current(event);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
};
