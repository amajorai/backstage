// Where the toast tray goes while a dialog is open. It normally sits at the
// bottom centre, which is where the buttons of a dialog are once the window
// is hardly taller than the dialog.
import type { Position } from "@yusufceng1z/ding-react";

export interface Box {
  bottom: number;
  left: number;
  right: number;
  top: number;
}

export interface ToastPlace {
  /** Close to the bottom edge, not above the bottom bar. */
  low: boolean;
  position: Position;
  /** The widest a toast may be, in pixels, beside a dialog. */
  strip: number | null;
}

interface Surroundings {
  /** The buttons and fields in the open dialogs. Asked for only if needed. */
  controls: () => Box[];
  dialogs: Box[];
  /** Height of the toasts on screen. */
  trayHeight: number;
  window: { height: number; width: number };
}

/** The usual place. The offsets are the ones in index.css under "Toasts". */
export const HOME: ToastPlace = {
  low: false,
  position: "bottom-center",
  strip: null,
};
const LOW: ToastPlace = { ...HOME, low: true };
const TOP: ToastPlace = { ...HOME, position: "top-center" };
const HOME_EDGE = 48;
const LOW_EDGE = 8;
const EDGE = 12;
/** Between a toast and a dialog. */
const GAP = 8;
/** The widest toast: its icon, 340px of text and its close button. */
const WIDTH = 432;
/** A toast narrower than this is a tall column of single words. */
const MIN_STRIP = 200;
/** A title with one line under it, so a toast that gets one need not move. */
const MIN_HEIGHT = 60;

/** Places over a dialog that leaves no room around it, the usual one first. */
const OVER: ToastPlace[] = [
  HOME,
  LOW,
  TOP,
  { ...HOME, position: "bottom-left" },
  { ...HOME, position: "bottom-right" },
  { ...HOME, position: "top-left" },
  { ...HOME, position: "top-right" },
];

function boxOf(
  { low, position }: ToastPlace,
  { trayHeight, window: { height, width } }: Surroundings
): Box {
  const tall = Math.max(trayHeight, MIN_HEIGHT);
  const wide = Math.min(WIDTH, width - 2 * EDGE);
  let left = (width - wide) / 2;
  if (position.endsWith("left")) {
    left = EDGE;
  } else if (position.endsWith("right")) {
    left = width - EDGE - wide;
  }
  const edge = low ? LOW_EDGE : HOME_EDGE;
  const top = position.startsWith("top") ? EDGE : height - edge - tall;
  return { bottom: top + tall, left, right: left + wide, top };
}

/** The area two boxes share. */
function overlap(a: Box, b: Box): number {
  const wide = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const tall = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return Math.max(0, wide) * Math.max(0, tall);
}

const withGap = ({ bottom, left, right, top }: Box): Box => ({
  bottom: bottom + GAP,
  left: left - GAP,
  right: right + GAP,
  top: top - GAP,
});

/**
 * Clear of every open dialog: under it, beside it (as wide as the room there)
 * or above it. A dialog that fills the window gets the toast where it covers
 * the least of its buttons and fields.
 */
export function findToastPlace(around: Surroundings): ToastPlace {
  const { dialogs, window } = around;
  const isClear = (place: ToastPlace) => {
    const box = withGap(boxOf(place, around));
    return dialogs.every((dialog) => overlap(box, dialog) === 0);
  };
  for (const place of [HOME, LOW]) {
    if (isClear(place)) {
      return place;
    }
  }
  const before = Math.min(...dialogs.map((d) => d.left)) - EDGE - GAP;
  if (before >= MIN_STRIP) {
    return { low: false, position: "bottom-left", strip: before };
  }
  const after =
    window.width - Math.max(...dialogs.map((d) => d.right)) - EDGE - GAP;
  if (after >= MIN_STRIP) {
    return { low: false, position: "bottom-right", strip: after };
  }
  if (isClear(TOP)) {
    return TOP;
  }
  const controls = around.controls();
  let best = HOME;
  let least = Number.POSITIVE_INFINITY;
  for (const place of OVER) {
    const box = boxOf(place, around);
    const covered = controls.reduce((sum, c) => sum + overlap(box, c), 0);
    if (covered < least) {
      best = place;
      least = covered;
    }
  }
  return best;
}
