// Transcript helpers: engine words to source time, the word under the
// playhead, and a selection of words to the source range a "Delete" cuts.
// Pure: unit-tested.

import { isRecordingFootage } from "@/studio/lib/editing/media";
import { clamp } from "@/studio/lib/math";
import {
  outputToSource,
  sourceToOutput,
  type TimeRange,
} from "@/studio/lib/timeline";
import type {
  Clip,
  SpeechSourceKind,
  Transcript,
  TranscriptWord,
} from "@/studio/types";

/** A word as engines report it: seconds from the start of the audio. */
export interface EngineWord {
  text: string;
  start: number;
  end: number;
}

/**
 * Engine words (seconds, audio time) to transcript words (ms, source time).
 * Empty words are dropped, times are made finite and ordered, and every word
 * ends at or after its start.
 */
export const toSourceWords = (
  words: readonly EngineWord[],
  audioOffsetMs: number
): TranscriptWord[] => {
  const result: TranscriptWord[] = [];
  for (const word of words) {
    const text = word.text.trim();
    if (!(text && Number.isFinite(word.start))) {
      continue;
    }
    const start = Math.max(0, word.start) * 1000 + audioOffsetMs;
    const rawEnd = Number.isFinite(word.end) ? word.end * 1000 : 0;
    const end = Math.max(start, rawEnd + audioOffsetMs);
    result.push({
      text,
      start: Math.round(start),
      end: Math.round(end),
    });
  }
  return result.sort((a, b) => a.start - b.start);
};

/** The project's transcripts with `next` in place of the one of its source. */
export const replaceTranscript = (
  transcripts: readonly Transcript[] | undefined,
  next: Transcript
): Transcript[] => [
  ...(transcripts ?? []).filter(
    (transcript) => transcript.source !== next.source
  ),
  next,
];

export const transcriptFor = (
  transcripts: readonly Transcript[] | undefined,
  source: SpeechSourceKind | null
): Transcript | null =>
  source === null
    ? null
    : ((transcripts ?? []).find((transcript) => transcript.source === source) ??
      null);

/** Index of the word sounding at a source time, or -1 between words. */
export const wordIndexAtSource = (
  words: readonly TranscriptWord[],
  sourceMs: number
): number => {
  let low = 0;
  let high = words.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const word = words[middle];
    if (sourceMs < word.start) {
      high = middle - 1;
    } else if (sourceMs >= word.end) {
      low = middle + 1;
    } else {
      return middle;
    }
  }
  return -1;
};

/**
 * Index of the word under the playhead (output time), or -1. Only a clip
 * that plays the recording forward has words: other media, a freeze frame
 * or a reversed clip under the playhead has none.
 */
export const wordIndexAtOutput = (
  words: readonly TranscriptWord[],
  clips: readonly Clip[],
  outputMs: number
): number => {
  const position = outputToSource(clips, outputMs);
  return position && isRecordingFootage(position.clip)
    ? wordIndexAtSource(words, position.sourceMs)
    : -1;
};

/** True when the middle of the word is still in the video. */
export const isWordKept = (
  word: TranscriptWord,
  clips: readonly Clip[]
): boolean => sourceToOutput(clips, (word.start + word.end) / 2) !== null;

/**
 * Output time to seek to for a click on a word: its start, or for a word
 * whose start was cut, its middle. Null when the word is cut out.
 */
export const wordSeekTime = (
  word: TranscriptWord,
  clips: readonly Clip[]
): number | null =>
  sourceToOutput(clips, word.start) ??
  sourceToOutput(clips, (word.start + word.end) / 2);

/** Most of a neighbouring pause that a word cut also takes (ms). */
export const MAX_GAP_TAKEN_MS = 120;

/**
 * Source range removed when the words `from` to `to` (inclusive, any order)
 * are deleted: from the start of the first to the end of the last, plus up
 * to half of the pause on each side (at most `MAX_GAP_TAKEN_MS`), so the
 * neighbours keep their own sound and the cut does not leave a double pause.
 */
export const selectionToSourceRange = (
  words: readonly TranscriptWord[],
  from: number,
  to: number
): TimeRange | null => {
  if (words.length === 0) {
    return null;
  }
  const first = clamp(Math.min(from, to), 0, words.length - 1);
  const last = clamp(Math.max(from, to), 0, words.length - 1);
  const start = words[first].start;
  const end = words[last].end;
  const before = first > 0 ? words[first - 1].end : null;
  const after = last < words.length - 1 ? words[last + 1].start : null;
  const takeBefore =
    before === null
      ? 0
      : Math.min(MAX_GAP_TAKEN_MS, Math.max(0, start - before) / 2);
  const takeAfter =
    after === null
      ? 0
      : Math.min(MAX_GAP_TAKEN_MS, Math.max(0, after - end) / 2);
  return { start: start - takeBefore, end: end + takeAfter };
};

/** Indexes of the words that overlap any of the ranges (source time). */
export const wordsInRanges = (
  words: readonly TranscriptWord[],
  ranges: readonly TimeRange[]
): Set<number> => {
  const hits = new Set<number>();
  for (const [index, word] of words.entries()) {
    for (const range of ranges) {
      if (word.start < range.end && word.end > range.start) {
        hits.add(index);
        break;
      }
    }
  }
  return hits;
};

/** Plain text of the words, for agent answers and copy. */
export const transcriptText = (words: readonly TranscriptWord[]): string =>
  words.map((word) => word.text).join(" ");
