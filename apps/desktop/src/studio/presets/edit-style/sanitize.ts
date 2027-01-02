// A stored or imported style inside the editor's limits: a damaged part is
// dropped, a damaged field inside a part reads as its default. Pure.

import {
  isPlainObject,
  readBoolean,
  readNumber,
  readString,
} from "@/lib/presets/sanitize-fields";
import { sanitizeCaptionStyle } from "@/studio/presets/caption-style";
import {
  type EditStyle,
  type LayoutRule,
  type PaceRule,
  type SoundRule,
  STYLE_PART_KEYS,
  type StyleEvidence,
  type StylePart,
  type TitleRule,
  type ZoomRule,
} from "@/studio/presets/edit-style/types";
import { sanitizeLayoutLook } from "@/studio/presets/layout-look";
import { sanitizeTitleStyle } from "@/studio/presets/title-style";
import { DEFAULT_ZOOM_EASE_MS, DEFAULT_ZOOM_SCALE } from "@/studio/types";

/** 1: pace, captions, layout and titles; zooms and sound are optional. */
export const EDIT_STYLE_SCHEMA_VERSION = 1;

/** Limits of the rules, used here and by the style editor. */
export const STYLE_LIMITS = {
  cutsPerMinute: { min: 0, max: 90 },
  hookCuts: { min: 0, max: 8 },
  maxSilenceMs: { min: 250, max: 5000 },
  punchIn: { min: 1, max: 1.5 },
  openingTitleMs: { min: 1000, max: 10_000 },
  zoomScale: { min: 1.05, max: 3 },
  zoomEaseMs: { min: 0, max: 8000 },
  loudness: { min: -30, max: -8 },
} as const;

/** How much closer every second shot is when nothing else was asked for. */
export const DEFAULT_PUNCH_IN = 1.15;
export const DEFAULT_OPENING_TITLE_MS = 3000;
/** What most sites play videos at. */
export const DEFAULT_LOUDNESS = -14;

const MAX_EVIDENCE = 12;
const MAX_EVIDENCE_TEXT = 200;

const readEvidence = (value: unknown): StyleEvidence[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const notes: StyleEvidence[] = [];
  for (const note of value.slice(0, MAX_EVIDENCE)) {
    if (!(isPlainObject(note) && typeof note.text === "string")) {
      continue;
    }
    notes.push({
      text: note.text.slice(0, MAX_EVIDENCE_TEXT),
      referenceId: readString(note.referenceId, ""),
      atMs: readNumber(note.atMs, 0, 0),
      ...(typeof note.frame === "string" ? { frame: note.frame } : {}),
    });
  }
  return notes;
};

const readPart = <T>(
  value: unknown,
  readValue: (value: unknown) => T | null
): StylePart<T> | null => {
  if (!isPlainObject(value)) {
    return null;
  }
  const read = readValue(value.value);
  return read === null
    ? null
    : {
        on: readBoolean(value.on, true),
        value: read,
        evidence: readEvidence(value.evidence),
        ...(value.changed === true ? { changed: true as const } : {}),
      };
};

export const sanitizePaceRule = (value: unknown): PaceRule | null => {
  if (!isPlainObject(value)) {
    return null;
  }
  const { cutsPerMinute, hookCuts, maxSilenceMs, punchIn } = STYLE_LIMITS;
  return {
    cutsPerMinute: readNumber(
      value.cutsPerMinute,
      0,
      cutsPerMinute.min,
      cutsPerMinute.max
    ),
    hookCuts: Math.round(
      readNumber(value.hookCuts, 0, hookCuts.min, hookCuts.max)
    ),
    maxSilenceMs:
      typeof value.maxSilenceMs === "number" &&
      Number.isFinite(value.maxSilenceMs)
        ? Math.round(
            readNumber(
              value.maxSilenceMs,
              maxSilenceMs.max,
              maxSilenceMs.min,
              maxSilenceMs.max
            )
          )
        : null,
    punchIn: readNumber(
      value.punchIn,
      DEFAULT_PUNCH_IN,
      punchIn.min,
      punchIn.max
    ),
  };
};

export const sanitizeLayoutRule = (value: unknown): LayoutRule | null => {
  const look = sanitizeLayoutLook(value);
  if (!(look && isPlainObject(value))) {
    return null;
  }
  return {
    ...look,
    keepCamera: readBoolean(value.keepCamera, false),
    keepCursor: readBoolean(value.keepCursor, false),
  };
};

export const sanitizeTitleRule = (value: unknown): TitleRule | null => {
  if (!isPlainObject(value)) {
    return null;
  }
  const look = sanitizeTitleStyle(value.look);
  const { min, max } = STYLE_LIMITS.openingTitleMs;
  return look
    ? {
        look,
        openingTitle: readBoolean(value.openingTitle, false),
        openingTitleMs: Math.round(
          readNumber(value.openingTitleMs, DEFAULT_OPENING_TITLE_MS, min, max)
        ),
        uppercase: readBoolean(value.uppercase, false),
      }
    : null;
};

export const sanitizeZoomRule = (value: unknown): ZoomRule | null => {
  if (!isPlainObject(value)) {
    return null;
  }
  const { zoomScale, zoomEaseMs } = STYLE_LIMITS;
  return {
    scale: readNumber(
      value.scale,
      DEFAULT_ZOOM_SCALE,
      zoomScale.min,
      zoomScale.max
    ),
    easeMs: Math.round(
      readNumber(
        value.easeMs,
        DEFAULT_ZOOM_EASE_MS,
        zoomEaseMs.min,
        zoomEaseMs.max
      )
    ),
  };
};

/** A sound part without a loudness has nothing to say. */
export const sanitizeSoundRule = (value: unknown): SoundRule | null => {
  if (!(isPlainObject(value) && Number.isFinite(value.loudness))) {
    return null;
  }
  const { min, max } = STYLE_LIMITS.loudness;
  return { loudness: readNumber(value.loudness, DEFAULT_LOUDNESS, min, max) };
};

/** Null when the value is not a style: not one part of it can be read. */
export const sanitizeEditStyle = (value: unknown): EditStyle | null => {
  if (!isPlainObject(value)) {
    return null;
  }
  const zooms = readPart(value.zooms, sanitizeZoomRule);
  const sound = readPart(value.sound, sanitizeSoundRule);
  const style: EditStyle = {
    pace: readPart(value.pace, sanitizePaceRule),
    captions: readPart(value.captions, sanitizeCaptionStyle),
    layout: readPart(value.layout, sanitizeLayoutRule),
    titles: readPart(value.titles, sanitizeTitleRule),
    ...(zooms ? { zooms } : {}),
    ...(sound ? { sound } : {}),
    collectionId:
      typeof value.collectionId === "string" ? value.collectionId : null,
  };
  return STYLE_PART_KEYS.some((key) => style[key]) ? style : null;
};
