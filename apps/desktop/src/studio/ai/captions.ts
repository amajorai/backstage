// Captions from a transcript: words still in the video grouped into short
// lines, timed in OUTPUT time (the edited video), so the preview, the
// burned-in export and the SRT/VTT files all agree after cuts, speed
// changes and reorders. Words corrected in the transcript show their new
// text (`edit.captions.wordFixes`). Pure: unit-tested.

import { speechTrackOf } from "@/studio/ai/audio-source";
import { transcriptFor } from "@/studio/ai/transcript";
import { correctedWords } from "@/studio/ai/word-edits";
import { footageIndex, wordOutputSpans } from "@/studio/ai/word-timing";
import type { CaptionFrame } from "@/studio/lib/caption-layout";
import { clamp } from "@/studio/lib/math";
import { outputDuration } from "@/studio/lib/timeline";
import {
  type CaptionSettings,
  type Clip,
  MAX_CAPTION_WORDS,
  MIN_CAPTION_WORDS,
  type StudioProject,
  type TranscriptWord,
  type VideoEdit,
} from "@/studio/types";

/** One word of a caption line, in output time (ms). */
export interface CaptionWord {
  text: string;
  start: number;
  end: number;
}

export interface CaptionCue {
  text: string;
  /** Output time (ms). */
  start: number;
  end: number;
  /** The words of the line, in order, for word by word animation. */
  words: CaptionWord[];
}

/** A pause at least this long between words starts a new line (ms). */
export const CAPTION_PAUSE_MS = 700;
/**
 * A line stays up this long after its last word when nothing follows, or
 * until the next line or the end of the video when that comes first (ms).
 */
export const CAPTION_HOLD_MS = 400;
/** No line is shown for less than this (ms). */
export const MIN_CAPTION_MS = 500;

const SENTENCE_END = /[.!?]["')\]]*$/;

type TimedWord = CaptionWord;

/**
 * Caption lines. A line ends after `maxWordsPerLine` words, at a pause of
 * `CAPTION_PAUSE_MS` or more (a cut that joins two distant moments is not a
 * pause in the output, so it is judged in output time), and after a word
 * that ends a sentence. Words that were cut out are left out; a word whose
 * moment plays twice (a clip used twice) is captioned twice.
 */
export const buildCaptionCues = (
  words: readonly TranscriptWord[],
  clips: readonly Clip[],
  settings: Pick<CaptionSettings, "maxWordsPerLine">
): CaptionCue[] => {
  const maxWords = Math.round(
    clamp(settings.maxWordsPerLine, MIN_CAPTION_WORDS, MAX_CAPTION_WORDS)
  );
  const index = footageIndex(clips);
  const timed: TimedWord[] = [];
  for (const word of words) {
    for (const span of wordOutputSpans(index, word)) {
      timed.push({ text: word.text, start: span.start, end: span.end });
    }
  }
  // Output order: after a reorder it is not the order of the transcript.
  timed.sort((a, b) => a.start - b.start);

  const groups: TimedWord[][] = [];
  let current: TimedWord[] = [];
  for (const word of timed) {
    const previous = current.at(-1);
    const breakHere =
      previous !== undefined &&
      (current.length >= maxWords ||
        word.start - previous.end >= CAPTION_PAUSE_MS ||
        SENTENCE_END.test(previous.text));
    if (breakHere) {
      groups.push(current);
      current = [];
    }
    current.push(word);
  }
  if (current.length > 0) {
    groups.push(current);
  }

  const cues: CaptionCue[] = groups.map((group) => ({
    text: group.map((word) => word.text).join(" "),
    start: group[0].start,
    end: (group.at(-1) as TimedWord).end,
    words: group,
  }));
  // The last line holds until the video ends, not past it.
  const videoEnd = outputDuration(clips);
  for (const [index, cue] of cues.entries()) {
    const next = cues[index + 1];
    const limit = next ? next.start : videoEnd;
    const wanted = Math.max(
      cue.end + CAPTION_HOLD_MS,
      cue.start + MIN_CAPTION_MS
    );
    // Never into the next line, even when the engine's word times overlap.
    cue.end = Math.max(cue.start, Math.min(wanted, limit));
  }
  return cues;
};

/** The cue showing at an output time, or null. Cues are sorted and disjoint. */
export const cueAt = (
  cues: readonly CaptionCue[],
  outputMs: number
): CaptionCue | null => {
  let low = 0;
  let high = cues.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const cue = cues[middle];
    if (outputMs < cue.start) {
      high = middle - 1;
    } else if (outputMs >= cue.end) {
      low = middle + 1;
    } else {
      return cue;
    }
  }
  return null;
};

/** The caption line showing at an output time and that time, or null. */
export const captionFrameAt = (
  cues: readonly CaptionCue[],
  outputMs: number
): CaptionFrame | null => {
  const cue = cueAt(cues, outputMs);
  return cue ? { cue, timeMs: outputMs } : null;
};

/**
 * The caption lines of a project: from the transcript of its speech track,
 * with the words corrected in the transcript, laid out on the given edit.
 * Empty without a transcript.
 */
export const projectCaptionCues = (
  project: Pick<StudioProject, "sources" | "transcripts">,
  edit: Pick<VideoEdit, "clips" | "captions">
): CaptionCue[] => {
  const track = speechTrackOf(project.sources);
  const transcript = transcriptFor(project.transcripts, track?.kind ?? null);
  return transcript
    ? buildCaptionCues(
        correctedWords(transcript.words, edit.captions.wordFixes),
        edit.clips,
        edit.captions
      )
    : [];
};
