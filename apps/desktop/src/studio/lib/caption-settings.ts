// The rules of caption settings, in one place: the editor applies them on
// every change (`updateCaptions`) and the collaboration validator on every
// merge (`collab/normalize.ts`), so a shared session and solo editing always
// agree on what a valid setting is.

import { clamp } from "@/studio/lib/math";
import {
  type CaptionPosition,
  type CaptionSettings,
  DEFAULT_CAPTION_SETTINGS,
  MAX_CAPTION_SIZE,
  MAX_CAPTION_WORDS,
  MIN_CAPTION_SIZE,
  MIN_CAPTION_WORDS,
} from "@/studio/types";

const CAPTION_POSITIONS: readonly CaptionPosition[] = [
  "bottom",
  "middle",
  "top",
];

const finiteOr = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

/**
 * Caption settings inside their limits: size and words per line clamped
 * (words rounded to a whole number), and a missing or damaged field set to
 * its default. Keys this version does not know are kept. Idempotent.
 */
export const sanitizeCaptionSettings = (
  value: Partial<CaptionSettings> | undefined
): CaptionSettings => {
  const defaults = DEFAULT_CAPTION_SETTINGS;
  const settings = value ?? {};
  return {
    ...settings,
    enabled:
      typeof settings.enabled === "boolean"
        ? settings.enabled
        : defaults.enabled,
    position: CAPTION_POSITIONS.includes(settings.position as CaptionPosition)
      ? (settings.position as CaptionPosition)
      : defaults.position,
    size: clamp(
      finiteOr(settings.size, defaults.size),
      MIN_CAPTION_SIZE,
      MAX_CAPTION_SIZE
    ),
    maxWordsPerLine: Math.round(
      clamp(
        finiteOr(settings.maxWordsPerLine, defaults.maxWordsPerLine),
        MIN_CAPTION_WORDS,
        MAX_CAPTION_WORDS
      )
    ),
  };
};
