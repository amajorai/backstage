// Editing the video through its transcript, the pure part: which source
// ranges "Keep only" cuts and "Restore" brings back for a word selection,
// and the corrected text of words (`CaptionSettings.wordFixes`). Pure:
// unit-tested.

import { MAX_GAP_TAKEN_MS } from "@/studio/ai/transcript";
import { clamp } from "@/studio/lib/math";
import type { TimeRange } from "@/studio/lib/timeline";
import type { TranscriptWord, WordFixes } from "@/studio/types";

/** Longest corrected text of one word, in characters. */
export const MAX_WORD_FIX_LENGTH = 80;

/** Inclusive, ordered and clamped word indexes, or null without words. */
export const wordBounds = (
  words: readonly unknown[],
  from: number,
  to: number
): [number, number] | null =>
  words.length === 0
    ? null
    : [
        clamp(Math.min(from, to), 0, words.length - 1),
        clamp(Math.max(from, to), 0, words.length - 1),
      ];

/** Room taken at the outer edge of a word with no neighbour on that side. */
const edgePad = (gap: number): number =>
  Math.min(MAX_GAP_TAKEN_MS, Math.max(0, gap));

/** Half the pause between two words, at most `MAX_GAP_TAKEN_MS`. */
const halfPause = (gap: number): number =>
  Math.min(MAX_GAP_TAKEN_MS, Math.max(0, gap) / 2);

/**
 * The source range "Keep only" keeps for the words `from` to `to`: from the
 * first word's start to the last word's end, with up to half the pause on
 * each side (at most `MAX_GAP_TAKEN_MS`), so no kept word loses its edge and
 * no neighbour's sound comes along.
 */
export const keepSourceRange = (
  words: readonly TranscriptWord[],
  from: number,
  to: number
): TimeRange | null => {
  const bounds = wordBounds(words, from, to);
  if (!bounds) {
    return null;
  }
  const [first, last] = bounds;
  const start = words[first].start;
  const end = words[last].end;
  const before =
    first > 0 ? halfPause(start - words[first - 1].end) : edgePad(start);
  const after =
    last < words.length - 1
      ? halfPause(words[last + 1].start - end)
      : MAX_GAP_TAKEN_MS;
  return { start: Math.max(0, start - before), end: end + after };
};

/**
 * Source ranges "Keep only" cuts: everything of the recording before and
 * after the kept range. `endMs` is the end of the recording.
 */
export const keepOnlyCutRanges = (
  words: readonly TranscriptWord[],
  from: number,
  to: number,
  endMs: number
): TimeRange[] => {
  const keep = keepSourceRange(words, from, to);
  if (!keep) {
    return [];
  }
  return [
    { start: 0, end: keep.start },
    { start: keep.end, end: Math.max(endMs, keep.end) },
  ].filter((range) => range.end > range.start);
};

/**
 * Source range "Restore" brings back for the words `from` to `to`, given
 * which words are still in the video (`kept`). Inside the selection every
 * pause comes back. Toward a neighbour that is still in the video the range
 * reaches the neighbour's middle, so the restored words join its clip with
 * no sliver of a cut left; toward a neighbour that stays cut it takes the
 * same half pause a delete takes.
 */
export const restoreSourceRange = (
  words: readonly TranscriptWord[],
  kept: readonly boolean[],
  from: number,
  to: number
): TimeRange | null => {
  const bounds = wordBounds(words, from, to);
  if (!bounds) {
    return null;
  }
  const [first, last] = bounds;
  const start = words[first].start;
  const end = words[last].end;
  const previous = first > 0 ? words[first - 1] : null;
  const next = last < words.length - 1 ? words[last + 1] : null;
  const middle = (word: TranscriptWord) => (word.start + word.end) / 2;
  let rangeStart = start - edgePad(start);
  if (previous) {
    rangeStart = kept[first - 1]
      ? Math.min(start, middle(previous))
      : start - halfPause(start - previous.end);
  }
  let rangeEnd = end + MAX_GAP_TAKEN_MS;
  if (next) {
    rangeEnd = kept[last + 1]
      ? Math.max(end, middle(next))
      : end + halfPause(next.start - end);
  }
  return { start: Math.max(0, rangeStart), end: rangeEnd };
};

/** Kept and cut words inside a selection. */
export const selectionCounts = (
  kept: readonly boolean[],
  first: number,
  last: number
): { kept: number; cut: number } => {
  let keptCount = 0;
  let cutCount = 0;
  for (let index = first; index <= last && index < kept.length; index++) {
    if (kept[index]) {
      keptCount += 1;
    } else {
      cutCount += 1;
    }
  }
  return { kept: keptCount, cut: cutCount };
};

// ---------------------------------------------------------------------------
// Corrected words
// ---------------------------------------------------------------------------

/**
 * Key of a word in `wordFixes`: its source times. Stable across every edit
 * of the timeline; a new transcription makes new words, and fixes of words
 * that no longer exist are simply not used.
 */
export const wordKey = (word: TranscriptWord): string =>
  `${word.start}:${word.end}`;

const WORD_KEY = /^\d+:\d+$/;

/** Corrected text as stored: one line, single spaces, at most the limit. */
export const cleanWordText = (text: string): string =>
  text.replace(/\s+/g, " ").trim().slice(0, MAX_WORD_FIX_LENGTH).trim();

/**
 * Word fixes that are safe to use: valid keys, non-empty one-line text.
 * Returns undefined when none is left, so an edit without fixes stays as it
 * was. Idempotent.
 */
export const sanitizeWordFixes = (value: unknown): WordFixes | undefined => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  const fixes: WordFixes = {};
  for (const [key, text] of Object.entries(value)) {
    if (!WORD_KEY.test(key) || typeof text !== "string") {
      continue;
    }
    const clean = cleanWordText(text);
    if (clean) {
      fixes[key] = clean;
    }
  }
  return Object.keys(fixes).length > 0 ? fixes : undefined;
};

/** The words with their corrected text. The same array when nothing changes. */
export const correctedWords = (
  words: readonly TranscriptWord[],
  fixes: WordFixes | undefined
): readonly TranscriptWord[] => {
  if (!fixes || Object.keys(fixes).length === 0) {
    return words;
  }
  return words.map((word) => {
    const text = fixes[wordKey(word)];
    // A damaged project file can hold anything here: only text is used.
    return typeof text === "string" && text && text !== word.text
      ? { ...word, text }
      : word;
  });
};

/**
 * Word fixes after setting the text of `word`. Text equal to what the model
 * heard, or empty, removes the fix (the word reads as heard again).
 */
export const withWordFix = (
  fixes: WordFixes | undefined,
  word: TranscriptWord,
  text: string
): WordFixes => {
  const next: WordFixes = { ...fixes };
  const clean = cleanWordText(text);
  const key = wordKey(word);
  if (clean && clean !== word.text) {
    next[key] = clean;
  } else {
    delete next[key];
  }
  return next;
};
