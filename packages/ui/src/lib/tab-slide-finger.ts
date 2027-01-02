/** What a finger on the content is doing, for tabs that slide (tab-slide.ts). */

/** The sides of the screen belong to the phone's own Back gesture, in px. */
const EDGE = 24;
/** How far a finger moves before its direction is read, in px. */
const SLOP = 8;
/** From this speed a finger that lets go turns the page, in px per ms. */
const FLICK = 0.3;
/** The speed is measured over the last moves of the finger, in ms. */
const RECENT = 100;
/** A finger that stood still this long before it let go is no flick, in ms. */
const PAUSE = 80;
const SCROLLS = /auto|scroll/;
/** With these the browser scrolls both ways, so they say nothing. */
const ORDINARY = /^(auto|manipulation)$/;
const OWN =
  "input, textarea, select, canvas, iframe, [contenteditable='true'], [role='slider']";

/** The ways a finger belongs to what is under it. */
interface Held {
  left: boolean;
  right: boolean;
}

/** A finger on the content. */
export interface Finger {
  /** The height of the open pane. */
  base: number;
  held: Held;
  /** How far the content is moved. */
  moved: number;
  moving: boolean;
  /** The frame's own padding, which a pane's height does not have. */
  pad: number;
  recent: { at: number; x: number }[];
  /** How far the bar was scrolled before. */
  scrolled: number | null;
  /** Where the content began to follow it. */
  start: number;
  target: Element;
  x: number;
  y: number;
}

/**
 * Whether the browser or a script uses the sideways moves on this. A list that
 * scrolls up and down has to say pan-y again to leave them to the slide.
 */
const usesSideways = ({ overflowY, touchAction }: CSSStyleDeclaration) =>
  !(
    ORDINARY.test(touchAction) ||
    (touchAction.startsWith("pan-y") && SCROLLS.test(overflowY))
  );

/**
 * Which ways a finger that moves from here belongs to what is under it. What
 * scrolls to the side takes both, or with `atEdge` the ways it has more to show.
 */
function heldBy(from: Element, frame: Element, atEdge: boolean): Held {
  const held = { left: false, right: false };
  let el: Element | null = from;
  for (; el && el !== frame; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (el.matches(OWN) || usesSideways(style)) {
      return { left: true, right: true };
    }
    const more = el.scrollWidth - el.clientWidth;
    if (more > 1 && SCROLLS.test(style.overflowX)) {
      held.left ||= !atEdge || el.scrollLeft < more - 1;
      held.right ||= !atEdge || el.scrollLeft > 1;
    }
  }
  return held;
}

/** A finger that lands on the content, or null when it is not for the slide. */
export function landed(
  event: TouchEvent,
  frame: HTMLElement,
  atEdge: boolean
): Finger | null {
  const [touch] = event.touches;
  const { clientX: x, clientY: y } = touch;
  if (event.touches.length > 1 || x <= EDGE || x >= innerWidth - EDGE) {
    return null;
  }
  const target = event.target as Element;
  const held = heldBy(target, frame, atEdge);
  return held.left && held.right
    ? null
    : {
        base: 0,
        held,
        moved: 0,
        moving: false,
        pad: 0,
        recent: [{ at: event.timeStamp, x }],
        scrolled: null,
        start: x,
        target,
        x,
        y,
      };
}

/** What the first moves of a finger are for; null when they do not say yet. */
export function reads({ held, target, x, y }: Finger, at: Touch, all: number) {
  const across = Math.abs(at.clientX - x);
  const down = Math.abs(at.clientY - y);
  if (all > 1) {
    return "page";
  }
  if (Math.max(across, down) < SLOP) {
    return null;
  }
  // Held first and then moved: what is dragged has its own code for that.
  const other = at.clientX < x ? held.left : held.right;
  return down > across || other || target.closest("[data-dragging]")
    ? "page"
    : "slide";
}

/**
 * Where the slide starts: where its direction was clear. A busy page gets few
 * moves, and the first may already be a whole flick.
 */
export const startOf = ({ x }: Finger, at: number) =>
  x + Math.sign(at - x) * SLOP;

/** How far a finger wants the content, not past a side that holds it. */
export function wayOf({ held, start }: Finger, at: number) {
  const way = at - start;
  return (held.left && way < 0) || (held.right && way > 0) ? 0 : way;
}

/** The last moves of a finger with this one; at least one before it. */
export function lately({ recent }: Finger, at: number, x: number) {
  const late = recent.filter((each) => at - each.at < RECENT);
  return [...(late.length > 0 ? late : recent.slice(-1)), { at, x }];
}

/** Which way a finger threw the content when it let go; 0 for no throw. */
export function thrown({ recent }: Finger, now: number) {
  const [first] = recent;
  const last = recent.at(-1) ?? first;
  const speed = (last.x - first.x) / Math.max(1, last.at - first.at);
  return now - last.at > PAUSE || Math.abs(speed) <= FLICK
    ? 0
    : Math.sign(speed);
}
