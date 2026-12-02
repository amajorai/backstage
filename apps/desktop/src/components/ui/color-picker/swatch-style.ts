import type { CSSProperties } from "react";

/** Checkerboard drawn behind see-through colors (8px tiles). */
export const CHECKERBOARD_IMAGE =
  "linear-gradient(45deg, #ccc 25%, transparent 25%), linear-gradient(-45deg, #ccc 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #ccc 75%), linear-gradient(-45deg, transparent 75%, #ccc 75%)";

/**
 * How a swatch shows see-through colors:
 * - "plain": the color as is.
 * - "clear-rgba": a fully clear `rgba(..., 0)` shows the checkerboard.
 * - "any-rgba": every `rgba()` color is drawn clear, and a fully clear one
 *   shows the checkerboard (the text shadow swatch).
 */
export type SwatchMode = "plain" | "clear-rgba" | "any-rgba";

const isRgba = (color: string) => color.startsWith("rgba");
const isClearRgba = (color: string) => isRgba(color) && color.endsWith("0)");

export function swatchStyle(
  color: string,
  mode: SwatchMode = "plain"
): CSSProperties {
  if (mode === "plain") {
    return { backgroundColor: color };
  }
  const drawnClear = mode === "any-rgba" ? isRgba(color) : isClearRgba(color);
  return {
    backgroundColor: drawnClear ? "transparent" : color,
    backgroundImage: isClearRgba(color) ? CHECKERBOARD_IMAGE : "none",
    backgroundSize: "8px 8px",
  };
}
