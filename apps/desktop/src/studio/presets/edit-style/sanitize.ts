// A stored or imported style inside the editor's limits: a damaged part is
// dropped, a damaged field inside a part reads as its default. Pure.

import {
  isPlainObject,
  readBoolean,
  readNumber,
  readString,
} from "@/lib/presets/sanitize-fields";
import { sanitizeCaptionStyle } from "@/studio/presets/caption-style";
import type {
  EditStyle,
  LayoutRule,
  PaceRule,
  StyleEvidence,
  StylePart,
  TitleRule,
} from "@/studio/presets/edit-style/types";
import { sanitizeLayoutLook } from "@/studio/presets/layout-look";
import { sanitizeTitleStyle } from "@/studio/presets/title-style";

/** 1: pace, captions, layout and titles. */
export const EDIT_STYLE_SCHEMA_VERSION = 1;

/** Limits of the pace and title rules, used here and by the style editor. */
export const STYLE_LIMITS = {
  cutsPerMinute: { min: 0, max: 90 },
  hookCuts: { min: 0, max: 8 },
  maxSilenceMs: { min: 250, max: 5000 },
  punchIn: { min: 1, max: 1.5 },
  openingTitleMs: { min: 1000, max: 10_000 },
} as const;

/** How much closer every second shot is when nothing else was asked for. */
export const DEFAULT_PUNCH_IN = 1.15;
export const DEFAULT_OPENING_TITLE_MS = 3000;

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

/** Null when the value is not a style: not one part of it can be read. */
export const sanitizeEditStyle = (value: unknown): EditStyle | null => {
  if (!isPlainObject(value)) {
    return null;
  }
  const style: EditStyle = {
    pace: readPart(value.pace, sanitizePaceRule),
    captions: readPart(value.captions, sanitizeCaptionStyle),
    layout: readPart(value.layout, sanitizeLayoutRule),
    titles: readPart(value.titles, sanitizeTitleRule),
    collectionId:
      typeof value.collectionId === "string" ? value.collectionId : null,
  };
  return style.pace || style.captions || style.layout || style.titles
    ? style
    : null;
};
