// Voice activity: from per-frame speech probabilities (Silero VAD) to speech
// segments, and from speech segments to the silences the editor can cut.
// Pure, no DOM: unit-tested.
//
// Times here are milliseconds from the start of the analysed audio. The
// caller adds the audio track's offset to get source time.

import { clamp } from "@/studio/lib/math";
import type { TimeRange } from "@/studio/lib/timeline";

export interface SilenceSettings {
  /** Shortest pause that counts as a silence to cut (ms). */
  minSilenceMs: number;
  /** Audio kept before and after every piece of speech (ms). */
  paddingMs: number;
  /**
   * 0 to 1. Higher counts quieter or less clear sound as speech, so fewer
   * and shorter silences are found.
   */
  sensitivity: number;
}

export const DEFAULT_SILENCE_SETTINGS: SilenceSettings = {
  minSilenceMs: 700,
  paddingMs: 150,
  sensitivity: 0.5,
};

export const MIN_SILENCE_LENGTH_MS = 200;
export const MAX_SILENCE_LENGTH_MS = 5000;
export const MAX_SILENCE_PADDING_MS = 1000;

/** Speech shorter than this is a click or a breath, not speech (ms). */
export const MIN_SPEECH_MS = 120;
/** The "off" threshold sits this far below the "on" threshold (hysteresis). */
const HYSTERESIS_GAP = 0.15;
const MIN_ON_THRESHOLD = 0.15;
const MAX_ON_THRESHOLD = 0.85;

/**
 * The probability at which a frame starts speech. Sensitivity 0.5 gives 0.5,
 * Silero's own default; 1 gives 0.15 and 0 gives 0.85.
 */
export const speechThreshold = (sensitivity: number): number =>
  MAX_ON_THRESHOLD -
  clamp(sensitivity, 0, 1) * (MAX_ON_THRESHOLD - MIN_ON_THRESHOLD);

export interface SpeechOptions {
  /** Probability at which speech starts. */
  onThreshold: number;
  /** Probability below which speech ends. Defaults to on - 0.15. */
  offThreshold?: number;
  /** Speech segments shorter than this are dropped (ms). */
  minSpeechMs?: number;
  /** Gaps between speech shorter than this are bridged (ms). */
  minGapMs?: number;
}

/**
 * Speech segments from frame probabilities. A segment starts at the first
 * frame at or above `onThreshold` and ends at the first frame below
 * `offThreshold` (hysteresis: a probability that wobbles around one value
 * does not chop speech into pieces). Then gaps shorter than `minGapMs` are
 * bridged and segments shorter than `minSpeechMs` dropped.
 */
export const speechSegments = (
  probabilities: ArrayLike<number>,
  frameMs: number,
  options: SpeechOptions
): TimeRange[] => {
  const on = options.onThreshold;
  const off = Math.min(
    on,
    options.offThreshold ?? Math.max(0.01, on - HYSTERESIS_GAP)
  );
  const minSpeechMs = options.minSpeechMs ?? MIN_SPEECH_MS;
  const minGapMs = options.minGapMs ?? 0;

  const raw: TimeRange[] = [];
  let startFrame = -1;
  for (let index = 0; index < probabilities.length; index++) {
    const probability = probabilities[index];
    if (startFrame < 0) {
      if (probability >= on) {
        startFrame = index;
      }
    } else if (probability < off) {
      raw.push({ start: startFrame * frameMs, end: index * frameMs });
      startFrame = -1;
    }
  }
  if (startFrame >= 0) {
    raw.push({
      start: startFrame * frameMs,
      end: probabilities.length * frameMs,
    });
  }

  const merged: TimeRange[] = [];
  for (const segment of raw) {
    const last = merged.at(-1);
    if (last && segment.start - last.end < minGapMs) {
      last.end = segment.end;
    } else {
      merged.push({ ...segment });
    }
  }
  return merged.filter((segment) => segment.end - segment.start >= minSpeechMs);
};

/**
 * The silences between speech that are worth cutting: every gap of at least
 * `minSilenceMs`, shrunk by `paddingMs` on each side that touches speech (the
 * start and end of the audio have no speech to protect). A gap that is too
 * short after padding is left alone.
 */
export const silencesBetween = (
  speech: readonly TimeRange[],
  durationMs: number,
  settings: Pick<SilenceSettings, "minSilenceMs" | "paddingMs">
): TimeRange[] => {
  const padding = Math.max(0, settings.paddingMs);
  const minimum = Math.max(1, settings.minSilenceMs);
  const sorted = [...speech].sort((a, b) => a.start - b.start);
  const silences: TimeRange[] = [];
  let cursor = 0;
  let afterSpeech = false;
  const consider = (
    gapStart: number,
    gapEnd: number,
    beforeSpeech: boolean
  ) => {
    if (gapEnd - gapStart < minimum) {
      return;
    }
    const start = gapStart + (afterSpeech ? padding : 0);
    const end = gapEnd - (beforeSpeech ? padding : 0);
    if (end - start > 0) {
      silences.push({ start, end });
    }
  };
  for (const segment of sorted) {
    const start = clamp(segment.start, 0, durationMs);
    const end = clamp(segment.end, 0, durationMs);
    if (start > cursor) {
      consider(cursor, start, true);
    }
    cursor = Math.max(cursor, end);
    afterSpeech = true;
  }
  if (durationMs > cursor) {
    consider(cursor, durationMs, false);
  }
  return silences;
};

/** Silences to cut from VAD frame probabilities, with the user's settings. */
export const findSilences = (
  probabilities: ArrayLike<number>,
  frameMs: number,
  durationMs: number,
  settings: SilenceSettings
): TimeRange[] => {
  const speech = speechSegments(probabilities, frameMs, {
    onThreshold: speechThreshold(settings.sensitivity),
    // A pause shorter than the padding on both sides could never be cut.
    minGapMs: Math.min(settings.minSilenceMs, settings.paddingMs * 2),
  });
  return silencesBetween(speech, durationMs, settings);
};
