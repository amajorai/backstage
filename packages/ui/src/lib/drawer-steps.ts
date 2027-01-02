// Where a phone drawer goes when the finger lets go. No page needed, so the
// tests can read it.

/** How tall a drawer stands: about half the screen, or nearly all of it. */
export type DrawerSize = "full" | "half";

/** A quicker move than this, in px per ms, is a flick. */
const FLICK = 0.4;
/** Pulled this far below its half height, as a part of it, a drawer closes. */
const CLOSE_PART = 0.3;
/** A change of the visible height up to this, in px, is the browser's bar. */
const BROWSER_BAR = 60;

/** A finished pull. Heights are in px, measured from the drawer's foot. */
export interface Pull {
  /** The drawer's height when it is full. */
  full: number;
  /** The drawer's height when it is half. A short drawer has the same twice. */
  half: number;
  /** How much of the drawer was in view as the finger let go. */
  seen: number;
  /** How much was in view as the finger came down. */
  start: number;
  /** The speed at the end, in px per ms. Up is above zero. */
  velocity: number;
}

/** Full, half or closed: where a pull ends. */
export function pullEnd({
  full,
  half,
  seen,
  start,
  velocity,
}: Pull): DrawerSize | "closed" {
  const farBelow = half - seen > half * CLOSE_PART;
  if (velocity > FLICK) {
    return seen < half ? "half" : "full";
  }
  if (velocity < -FLICK && seen < half) {
    // From full, one flick goes to half. The next one closes.
    return start > half + 1 && !farBelow ? "half" : "closed";
  }
  if (velocity < -FLICK) {
    return "half";
  }
  if (farBelow) {
    return "closed";
  }
  return full > half && seen > (half + full) / 2 ? "full" : "half";
}

/** What `window` and its `visualViewport` say about the part in view. */
export interface ViewRoom {
  /** The height of the page's own window, in px. */
  innerHeight: number;
  /** The height that is in view, in px. */
  height: number;
  /** How far the part in view starts below the window's top, in px. */
  offsetTop: number;
  /** The zoom of the page; above 1 the person zoomed in. */
  scale: number;
}

/** What the phone keyboard hides, in px: below the part in view and above. */
export function keyboardRoom({
  height,
  innerHeight,
  offsetTop,
  scale,
}: ViewRoom): { above: number; below: number } {
  const hidden = innerHeight - height;
  if (scale > 1.01 || hidden <= BROWSER_BAR) {
    return { above: 0, below: 0 };
  }
  const above = Math.max(0, Math.round(offsetTop));
  return { above, below: Math.max(0, Math.round(hidden - above)) };
}
