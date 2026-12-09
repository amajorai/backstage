// Where transcript words play in the edited video. A word is "kept" while its
// middle is inside a clip that plays the recording forward, and it plays once
// for every such clip: after a reorder its output times are not in source
// order, and a recording moment used twice plays twice. Built for long
// transcripts: one index of the clips, then a binary search per word.
// Pure: unit-tested.

import { isRecordingFootage } from "@/studio/lib/editing/media";
import { clipOutputDuration, type TimeRange } from "@/studio/lib/timeline";
import type { Clip, TranscriptWord } from "@/studio/types";

interface FootageEntry {
  sourceStart: number;
  sourceEnd: number;
  speed: number;
  /** Output time the clip starts at. */
  outputStart: number;
  /** The clip just before it on the timeline continues straight into it. */
  joinedBefore: FootageEntry | null;
  joinedAfter: FootageEntry | null;
}

/** The recording's clips, sorted by source start, for word lookups. */
export interface FootageIndex {
  entries: FootageEntry[];
  /** Largest `sourceEnd` of `entries[0..i]`: bounds the backward search. */
  maxEnd: number[];
}

export const footageIndex = (clips: readonly Clip[]): FootageIndex => {
  const timeline: (FootageEntry | null)[] = [];
  let elapsed = 0;
  for (const clip of clips) {
    timeline.push(
      isRecordingFootage(clip)
        ? {
            sourceStart: clip.sourceStart,
            sourceEnd: clip.sourceEnd,
            speed: clip.speed,
            outputStart: elapsed,
            joinedBefore: null,
            joinedAfter: null,
          }
        : null
    );
    elapsed += clipOutputDuration(clip);
  }
  // A split (no cut between two clips at the same speed) does not break a word.
  for (let index = 1; index < timeline.length; index++) {
    const before = timeline[index - 1];
    const after = timeline[index];
    if (
      before &&
      after &&
      before.sourceEnd === after.sourceStart &&
      before.speed === after.speed
    ) {
      before.joinedAfter = after;
      after.joinedBefore = before;
    }
  }
  const entries = timeline
    .filter((entry): entry is FootageEntry => entry !== null)
    .sort((a, b) => a.sourceStart - b.sourceStart);
  const maxEnd: number[] = [];
  let largest = Number.NEGATIVE_INFINITY;
  for (const entry of entries) {
    largest = Math.max(largest, entry.sourceEnd);
    maxEnd.push(largest);
  }
  return { entries, maxEnd };
};

/** Entries that hold `sourceMs`, start inclusive, end exclusive, in source order. */
const entriesAt = (index: FootageIndex, sourceMs: number): FootageEntry[] => {
  const { entries, maxEnd } = index;
  // Last entry that starts at or before the time.
  let low = 0;
  let high = entries.length - 1;
  let last = -1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (entries[middle].sourceStart <= sourceMs) {
      last = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  const found: FootageEntry[] = [];
  let atEnd: FootageEntry | null = null;
  for (let position = last; position >= 0; position--) {
    if (maxEnd[position] < sourceMs) {
      break;
    }
    const entry = entries[position];
    if (sourceMs < entry.sourceEnd) {
      found.push(entry);
    } else if (sourceMs === entry.sourceEnd) {
      atEnd = entry;
    }
  }
  // The very last moment of a clip still shows (as `sourceToOutput` says).
  if (found.length === 0 && atEnd) {
    found.push(atEnd);
  }
  return found.reverse();
};

const outputOf = (entry: FootageEntry, sourceMs: number): number =>
  entry.outputStart + (sourceMs - entry.sourceStart) / entry.speed;

/** Output start of a word in an entry, reaching back over plain splits. */
const spanStart = (entry: FootageEntry, sourceMs: number): number => {
  let current = entry;
  while (sourceMs < current.sourceStart && current.joinedBefore) {
    current = current.joinedBefore;
  }
  return outputOf(current, Math.max(sourceMs, current.sourceStart));
};

const spanEnd = (entry: FootageEntry, sourceMs: number): number => {
  let current = entry;
  while (sourceMs > current.sourceEnd && current.joinedAfter) {
    current = current.joinedAfter;
  }
  return outputOf(current, Math.min(sourceMs, current.sourceEnd));
};

/**
 * Output spans of a word: one for every clip that holds its middle, in
 * source order of those clips. Empty when the word was cut. A word cut in
 * part keeps only the part that plays.
 */
export const wordOutputSpans = (
  index: FootageIndex,
  word: TranscriptWord
): TimeRange[] =>
  entriesAt(index, (word.start + word.end) / 2).map((entry) => {
    const start = spanStart(entry, word.start);
    return { start, end: Math.max(start, spanEnd(entry, word.end)) };
  });

/** For every word, whether it is still in the video. */
export const keptWordFlags = (
  words: readonly TranscriptWord[],
  clips: readonly Clip[]
): boolean[] => {
  const index = footageIndex(clips);
  return words.map(
    (word) => entriesAt(index, (word.start + word.end) / 2).length > 0
  );
};
