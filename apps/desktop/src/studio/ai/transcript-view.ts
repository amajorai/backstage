// What the transcript panel shows and how its selection moves: paragraphs
// of a long transcript (rendered and skipped as blocks) and the keyboard
// moves of the word selection. Pure: unit-tested.

import { clamp } from "@/studio/lib/math";
import type { TranscriptWord } from "@/studio/types";

/** Selected words: where the selection began and where it ends now. */
export interface WordSelection {
  anchor: number;
  focus: number;
}

/** First and last selected index, or null. */
export const selectionBounds = (
  selection: WordSelection | null
): [number, number] | null =>
  selection
    ? [
        Math.min(selection.anchor, selection.focus),
        Math.max(selection.anchor, selection.focus),
      ]
    : null;

/** A pause at least this long starts a new paragraph (ms). */
export const PARAGRAPH_PAUSE_MS = 1500;
/** A paragraph ends at the first sentence end after this many words. */
export const PARAGRAPH_MIN_WORDS = 40;
/** A paragraph never holds more words than this. */
export const PARAGRAPH_MAX_WORDS = 120;

const SENTENCE_END = /[.!?]["')\]]*$/;

/**
 * Paragraphs as inclusive word index ranges: a long pause starts one, a
 * sentence end after `PARAGRAPH_MIN_WORDS` words ends one, and none is
 * longer than `PARAGRAPH_MAX_WORDS`. Together they hold every word once.
 */
export const transcriptParagraphs = (
  words: readonly TranscriptWord[]
): [number, number][] => {
  const paragraphs: [number, number][] = [];
  let start = 0;
  for (let index = 1; index <= words.length; index++) {
    const length = index - start;
    const previous = words[index - 1];
    const word = words[index];
    const breakHere =
      word === undefined ||
      length >= PARAGRAPH_MAX_WORDS ||
      word.start - previous.end >= PARAGRAPH_PAUSE_MS ||
      (length >= PARAGRAPH_MIN_WORDS && SENTENCE_END.test(previous.text));
    if (breakHere) {
      paragraphs.push([start, index - 1]);
      start = index;
    }
  }
  return paragraphs;
};

export type SelectionKey =
  | "ArrowLeft"
  | "ArrowRight"
  | "ArrowUp"
  | "ArrowDown"
  | "Home"
  | "End";

/** Words an Up or Down key moves by: about one line of the panel. */
export const LINE_WORDS = 8;

const STEPS: Record<SelectionKey, (focus: number, count: number) => number> = {
  ArrowLeft: (focus) => focus - 1,
  ArrowRight: (focus) => focus + 1,
  ArrowUp: (focus) => focus - LINE_WORDS,
  ArrowDown: (focus) => focus + LINE_WORDS,
  Home: () => 0,
  End: (_focus, count) => count - 1,
};

export const isSelectionKey = (key: string): key is SelectionKey =>
  Object.hasOwn(STEPS, key);

/**
 * The selection after a key: it moves to the new word, or with `extend`
 * (Shift) keeps its anchor and moves its end. Without a selection the
 * first key selects the first word (the last for Home and End do their own).
 */
export const moveSelection = (
  selection: WordSelection | null,
  key: SelectionKey,
  extend: boolean,
  count: number
): WordSelection | null => {
  if (count <= 0) {
    return null;
  }
  if (!selection) {
    const index = key === "End" ? count - 1 : 0;
    return { anchor: index, focus: index };
  }
  const focus = clamp(STEPS[key](selection.focus, count), 0, count - 1);
  return extend
    ? { anchor: selection.anchor, focus }
    : { anchor: focus, focus };
};

/** Every word, for Ctrl/Cmd+A. */
export const selectAll = (count: number): WordSelection | null =>
  count > 0 ? { anchor: 0, focus: count - 1 } : null;
