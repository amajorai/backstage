// Path helpers shared by everything that paints on a 2D canvas.

import type { Canvas2D, Rect } from "@/studio/lib/compositor-types";
import { clamp } from "@/studio/lib/math";

/** Starts a new path: `rect` with corners rounded by `radius`. */
export const roundedRectPath = (
  ctx: Canvas2D,
  rect: Rect,
  radius: number
): void => {
  const r = clamp(radius, 0, Math.min(rect.width, rect.height) / 2);
  ctx.beginPath();
  ctx.moveTo(rect.x + r, rect.y);
  ctx.arcTo(
    rect.x + rect.width,
    rect.y,
    rect.x + rect.width,
    rect.y + rect.height,
    r
  );
  ctx.arcTo(
    rect.x + rect.width,
    rect.y + rect.height,
    rect.x,
    rect.y + rect.height,
    r
  );
  ctx.arcTo(rect.x, rect.y + rect.height, rect.x, rect.y, r);
  ctx.arcTo(rect.x, rect.y, rect.x + rect.width, rect.y, r);
  ctx.closePath();
};
