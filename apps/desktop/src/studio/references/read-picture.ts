// Reads what was saved about the look of a picture, inside its limits: its
// colours, and where the person or thing in front stands. Shared by the
// findings of a reference and the thumbnail part of a style. Pure.

import {
  isPlainObject,
  type PlainObject,
  readHexColor,
  readNumber,
} from "@/lib/presets/sanitize-fields";
import type {
  ColourFinding,
  ThumbnailSubject,
} from "@/studio/references/types";

const MAX_PALETTE = 5;

const fraction = (value: unknown, fallback: number): number =>
  readNumber(value, fallback, 0, 1);

export const readColour = (value: PlainObject): ColourFinding => ({
  brightness: fraction(value.brightness, 0.5),
  contrast: fraction(value.contrast, 0.5),
  saturation: fraction(value.saturation, 0.5),
  warmth: readNumber(value.warmth, 0, -1, 1),
  palette: (Array.isArray(value.palette) ? value.palette : [])
    .map((color) => readHexColor(color, ""))
    .filter(Boolean)
    .slice(0, MAX_PALETTE),
});

/** Null when nothing stands in front. */
export const readSubject = (value: unknown): ThumbnailSubject | null =>
  isPlainObject(value)
    ? {
        x: fraction(value.x, 0.5),
        y: fraction(value.y, 0.5),
        width: fraction(value.width, 0.4),
        height: fraction(value.height, 0.7),
      }
    : null;
