// Paints a transition between two main-track clips inside the video
// rectangle, from the look of the moment (`transition-look.ts`). The
// compositor clips to the rounded video rectangle first and hands in how to
// paint one clip's picture into a rectangle.

import type { Canvas2D, Rect } from "@/studio/lib/compositor-types";
import {
  revealRect,
  type SideLook,
  sideRect,
  type TransitionLook,
} from "@/studio/lib/transition-look";

/** Paints one side (its video and cursor) so it fills `rect`. */
export type PaintSide = (side: "from" | "to", rect: Rect) => void;

const paintSide = (
  ctx: Canvas2D,
  video: Rect,
  look: SideLook,
  side: "from" | "to",
  paint: PaintSide
): void => {
  if (look.alpha <= 0) {
    return;
  }
  const rect = sideRect(video, look);
  const shown = revealRect(rect, look);
  if (shown && shown.width <= 0) {
    return;
  }
  ctx.save();
  ctx.globalAlpha = Math.min(1, look.alpha);
  if (shown) {
    ctx.beginPath();
    ctx.rect(shown.x, shown.y, shown.width, shown.height);
    ctx.clip();
  }
  paint(side, rect);
  ctx.restore();
};

/**
 * Draws the outgoing side, the incoming side over it, then the overlay
 * colour. The caller has clipped to the video rectangle; the part of it no
 * side covers is black.
 */
export const drawTransition = (
  ctx: Canvas2D,
  video: Rect,
  look: TransitionLook,
  paint: PaintSide
): void => {
  ctx.fillStyle = "#000000";
  ctx.fillRect(video.x, video.y, video.width, video.height);
  paintSide(ctx, video, look.from, "from", paint);
  paintSide(ctx, video, look.to, "to", paint);
  if (look.overlay && look.overlay.alpha > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, look.overlay.alpha);
    ctx.fillStyle = look.overlay.color;
    ctx.fillRect(video.x, video.y, video.width, video.height);
    ctx.restore();
  }
};
