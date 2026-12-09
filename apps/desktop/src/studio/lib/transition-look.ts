// How a transition between two main-track clips looks at one moment: where
// each of the two pictures sits inside the video rectangle, how opaque it
// is, which part of it shows, and a colour laid over both. Pure; the
// compositor paints it (`transition-draw.ts`), so the preview and the export
// draw the same frame.
//
// The outgoing picture is painted first, the incoming one over it, then the
// overlay colour.

import type { Rect } from "@/studio/lib/compositor-types";
import { clamp, easeInOutCubic, lerp } from "@/studio/lib/math";
import type { TransitionType } from "@/studio/types";

/** Horizontal band of a picture that shows, as fractions of its width. */
export interface Reveal {
  from: number;
  to: number;
}

export interface SideLook {
  /** 0 to 1. A side at 0 is not painted. */
  alpha: number;
  /** Shift as a fraction of the video rectangle's width and height. */
  offsetX: number;
  offsetY: number;
  /** Size around the centre of the video rectangle (1 is its own size). */
  scale: number;
  /** Only this band of the picture shows; null shows all of it. */
  reveal: Reveal | null;
}

export interface TransitionLook {
  from: SideLook;
  to: SideLook;
  /** Colour painted over both pictures, or null. */
  overlay: { color: string; alpha: number } | null;
}

/** How far the outgoing picture grows in a zoom transition. */
export const ZOOM_OUT_GROWTH = 0.3;
/** Size the incoming picture starts at in a zoom transition. */
export const ZOOM_IN_START = 0.75;

/** Every transition, in the order the picker shows them. */
export const TRANSITION_TYPES: readonly TransitionType[] = [
  "crossfade",
  "dip-black",
  "dip-white",
  "slide-left",
  "slide-right",
  "slide-up",
  "slide-down",
  "wipe-left",
  "wipe-right",
  "zoom",
];

export const TRANSITION_LABELS: Record<TransitionType, string> = {
  crossfade: "Crossfade",
  "dip-black": "Dip to black",
  "dip-white": "Dip to white",
  "slide-left": "Slide left",
  "slide-right": "Slide right",
  "slide-up": "Slide up",
  "slide-down": "Slide down",
  "wipe-left": "Wipe left",
  "wipe-right": "Wipe right",
  zoom: "Zoom",
};

const side = (overrides: Partial<SideLook> = {}): SideLook => ({
  alpha: 1,
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  reveal: null,
  ...overrides,
});

const HIDDEN = side({ alpha: 0 });

/** `a * b` without a negative zero, so a resting side equals an untouched one. */
const times = (a: number, b: number): number => a * b + 0;

/** Both pictures pushed along one axis: the incoming one follows the outgoing one. */
const slide = (dx: number, dy: number, eased: number): TransitionLook => ({
  from: side({ offsetX: times(dx, eased), offsetY: times(dy, eased) }),
  to: side({
    offsetX: times(dx, eased - 1),
    offsetY: times(dy, eased - 1),
  }),
  overlay: null,
});

/** Half way, the picture underneath switches; the colour peaks at the switch. */
const dip = (color: string, progress: number): TransitionLook => {
  const first = progress < 0.5;
  return {
    from: first ? side() : HIDDEN,
    to: first ? HIDDEN : side(),
    overlay: {
      color,
      alpha: clamp(first ? progress * 2 : (1 - progress) * 2, 0, 1),
    },
  };
};

/**
 * The look of `type` at `progress` (0 when the transition starts, 1 when it
 * ends). Motion is eased; fades are linear, like the sound crossfade under
 * them.
 */
export const transitionLook = (
  type: TransitionType,
  progress: number
): TransitionLook => {
  const p = clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
  const eased = easeInOutCubic(p);
  switch (type) {
    case "crossfade":
      return { from: side(), to: side({ alpha: p }), overlay: null };
    case "dip-black":
      return dip("#000000", p);
    case "dip-white":
      return dip("#ffffff", p);
    case "slide-left":
      return slide(-1, 0, eased);
    case "slide-right":
      return slide(1, 0, eased);
    case "slide-up":
      return slide(0, -1, eased);
    case "slide-down":
      return slide(0, 1, eased);
    case "wipe-left":
      // The edge travels from the right to the left, uncovering the new clip.
      return {
        from: side(),
        to: side({ reveal: { from: 1 - eased, to: 1 } }),
        overlay: null,
      };
    case "wipe-right":
      return {
        from: side(),
        to: side({ reveal: { from: 0, to: eased } }),
        overlay: null,
      };
    case "zoom":
      return {
        from: side({ scale: 1 + ZOOM_OUT_GROWTH * eased }),
        to: side({ alpha: eased, scale: lerp(ZOOM_IN_START, 1, eased) }),
        overlay: null,
      };
    default:
      return { from: side(), to: side({ alpha: p }), overlay: null };
  }
};

/** Where one side's picture is drawn, given the video rectangle. */
export const sideRect = (video: Rect, look: SideLook): Rect => {
  const width = video.width * look.scale;
  const height = video.height * look.scale;
  return {
    x: video.x + (video.width - width) / 2 + look.offsetX * video.width,
    y: video.y + (video.height - height) / 2 + look.offsetY * video.height,
    width,
    height,
  };
};

/** The part of a side's rectangle that shows, or null when all of it does. */
export const revealRect = (rect: Rect, look: SideLook): Rect | null => {
  if (!look.reveal) {
    return null;
  }
  const from = clamp(look.reveal.from, 0, 1);
  const to = clamp(look.reveal.to, from, 1);
  return {
    x: rect.x + rect.width * from,
    y: rect.y,
    width: rect.width * (to - from),
    height: rect.height,
  };
};
