// The rules of caption settings, in one place: the editor applies them on
// every change (`updateCaptions`) and the collaboration validator on every
// merge (`collab/normalize.ts`), so a shared session and solo editing always
// agree on what a valid setting is.

import { readHexColor, readOneOf } from "@/lib/presets/sanitize-fields";
import { sanitizeWordFixes } from "@/studio/ai/word-edits";
import { clamp } from "@/studio/lib/math";
import {
  CAPTION_LIMITS,
  type CaptionEntrance,
  type CaptionFont,
  type CaptionHighlight,
  type CaptionPosition,
  type CaptionReveal,
  type CaptionSettings,
  DEFAULT_CAPTION_SETTINGS,
  MAX_CAPTION_SIZE,
  MAX_CAPTION_WORDS,
  MIN_CAPTION_SIZE,
  MIN_CAPTION_WORDS,
} from "@/studio/types";

export const CAPTION_POSITIONS: readonly CaptionPosition[] = [
  "bottom",
  "middle",
  "top",
];
export const CAPTION_REVEALS: readonly CaptionReveal[] = [
  "line",
  "word",
  "build",
];
export const CAPTION_HIGHLIGHTS: readonly CaptionHighlight[] = [
  "none",
  "color",
  "spoken",
  "box",
];
export const CAPTION_ENTRANCES: readonly CaptionEntrance[] = [
  "none",
  "pop",
  "fade",
  "rise",
  "bounce",
];
export const CAPTION_FONTS: readonly CaptionFont[] = [
  "system",
  "inter",
  "montserrat",
  "nunito",
  "playfair",
  "bebas",
  "anton",
  "mono",
];

const finiteOr = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

type LimitedKey = keyof typeof CAPTION_LIMITS;

const limited = (
  settings: Partial<CaptionSettings>,
  key: LimitedKey
): number => {
  const { min, max } = CAPTION_LIMITS[key];
  return clamp(
    finiteOr(settings[key], DEFAULT_CAPTION_SETTINGS[key]),
    min,
    max
  );
};

/** A `#rgb` colour written out as `#rrggbb`; other valid colours as they are. */
const readColor = (value: unknown, fallback: string): string => {
  const color = readHexColor(value, fallback).toLowerCase();
  return color.length === 4
    ? `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}`
    : color;
};

/**
 * Caption settings inside their limits: numbers clamped (words per line and
 * weight rounded), a missing or damaged field set to its default, and word
 * fixes reduced to the valid ones (absent when none). Keys this version does
 * not know are kept. Idempotent.
 */
export const sanitizeCaptionSettings = (
  value: Partial<CaptionSettings> | undefined
): CaptionSettings => {
  const defaults = DEFAULT_CAPTION_SETTINGS;
  const { wordFixes: rawFixes, ...settings } = value ?? {};
  const wordFixes = sanitizeWordFixes(rawFixes);
  return {
    ...settings,
    ...(wordFixes ? { wordFixes } : {}),
    enabled:
      typeof settings.enabled === "boolean"
        ? settings.enabled
        : defaults.enabled,
    position: readOneOf(
      settings.position,
      CAPTION_POSITIONS,
      defaults.position
    ),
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
    reveal: readOneOf(settings.reveal, CAPTION_REVEALS, defaults.reveal),
    entrance: readOneOf(
      settings.entrance,
      CAPTION_ENTRANCES,
      defaults.entrance
    ),
    entranceMs: Math.round(limited(settings, "entranceMs")),
    highlight: readOneOf(
      settings.highlight,
      CAPTION_HIGHLIGHTS,
      defaults.highlight
    ),
    activeScale: limited(settings, "activeScale"),
    upcomingOpacity: limited(settings, "upcomingOpacity"),
    font: readOneOf(settings.font, CAPTION_FONTS, defaults.font),
    weight: Math.round(limited(settings, "weight") / 100) * 100,
    uppercase:
      typeof settings.uppercase === "boolean"
        ? settings.uppercase
        : defaults.uppercase,
    textColor: readColor(settings.textColor, defaults.textColor),
    highlightColor: readColor(settings.highlightColor, defaults.highlightColor),
    strokeColor: readColor(settings.strokeColor, defaults.strokeColor),
    strokeWidth: limited(settings, "strokeWidth"),
    shadow: limited(settings, "shadow"),
    plateColor: readColor(settings.plateColor, defaults.plateColor),
    plateOpacity: limited(settings, "plateOpacity"),
  };
};
