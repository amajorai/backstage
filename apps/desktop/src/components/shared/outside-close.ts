import type { LightboxHandle } from "@ramka/react/lightbox";
import { type MouseEvent, type PointerEvent, useRef } from "react";

// A click or tap beside the picture closes the viewer (titantf/titan#1518).
// ramka closes only on a press on its Content itself, and our slides cover all
// of that, so the viewer puts these handlers on its Content. They are capture
// handlers: a zoomed-in picture stops its own pointer events from bubbling.

/** How far a press may move and still be a click, in px (ramka's tap too). */
const SLOP = 10;

/**
 * Drawn over the slides but not always pressable: the caption and the counter
 * let presses through, and so does a disabled button.
 */
const OVERLAYS =
  "[data-ramka-caption], [data-ramka-counter], [data-ramka-previous], [data-ramka-next], [data-ramka-zoom-in], [data-ramka-zoom-out]";

/** On the viewer while the picture is pulled, and as it settles or leaves. */
const PULL_MARKS = [
  "data-pulling",
  "data-pull-dismissing",
  "data-pull-snapping",
] as const;

/** The parts of a pointer event that decide; `currentTarget` is the viewer. */
export interface ViewerPointer {
  button: number;
  clientX: number;
  clientY: number;
  currentTarget: Element;
  isPrimary: boolean;
  target: EventTarget;
}

/** A press that began beside the picture and is still a click: its start. */
export interface OutsidePress {
  x: number;
  y: number;
}

/**
 * Nothing to see yet (still loading, or it failed) and no known size: the
 * picture's box is then the whole slide, all of it empty.
 */
function isBlank(media: Element): boolean {
  const drawn =
    media.hasAttribute("data-width") || media.hasAttribute("data-placeholder");
  return !drawn && media.querySelector("img")?.naturalWidth === 0;
}

/** Is this point of the viewer empty: no picture, control or text there? */
function isOutside(event: ViewerPointer): boolean {
  const target = event.target as Element;
  if (!target.closest("[data-ramka-slides]")) {
    return false;
  }
  const media = target.closest("[data-ramka-media]");
  if (media && !isBlank(media)) {
    return false;
  }
  const overlays = Array.from(event.currentTarget.querySelectorAll(OVERLAYS));
  return !overlays.some((overlay) => {
    const box = overlay.getBoundingClientRect();
    return (
      event.clientX >= box.left &&
      event.clientX < box.right &&
      event.clientY >= box.top &&
      event.clientY < box.bottom
    );
  });
}

/** A pointer went down: the press that may close. A second finger ends it. */
export function startPress(event: ViewerPointer): OutsidePress | null {
  return event.isPrimary && event.button === 0 && isOutside(event)
    ? { x: event.clientX, y: event.clientY }
    : null;
}

/** The pointer moved or went up: null once it is a drag, a swipe or a pull. */
export function keepPress(
  press: OutsidePress | null,
  event: ViewerPointer
): OutsidePress | null {
  if (!press) {
    return null;
  }
  const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
  const pulled = PULL_MARKS.some((mark) =>
    event.currentTarget.hasAttribute(mark)
  );
  return moved > SLOP || pulled ? null : press;
}

/**
 * Does the click after `press` close the viewer? `detail` is the click's
 * count: 2 is the second half of a double click (on the thumbnail that opened
 * the viewer, say), 0 is a key on a button.
 */
export const closesViewer = (
  press: OutsidePress | null,
  detail: number
): boolean => press !== null && detail === 1;

/** The handlers for `LightboxContent` that close `handle`'s viewer. */
export function useOutsideClose(handle: LightboxHandle) {
  const press = useRef<OutsidePress | null>(null);
  const keep = (event: PointerEvent<HTMLElement>) => {
    press.current = keepPress(press.current, event);
  };
  return {
    onClick: (event: MouseEvent<HTMLElement>) => {
      const closes = closesViewer(press.current, event.detail);
      press.current = null;
      if (closes && handle.isOpen) {
        handle.close();
      }
    },
    onPointerCancelCapture: () => {
      press.current = null;
    },
    onPointerDownCapture: (event: PointerEvent<HTMLElement>) => {
      press.current = startPress(event);
    },
    onPointerMoveCapture: keep,
    onPointerUpCapture: keep,
  };
}
