// Sample caption lines for the style previews (the caption settings and the
// preset swatches). Pure: unit-tested.

import type { CaptionCue } from "@/studio/ai/captions";
import type { CaptionFrame } from "@/studio/lib/caption-layout";
import type { CaptionSettings } from "@/studio/types";

/** Time between two sample words while the animation plays (ms). */
export const SAMPLE_GAP_MS = 420;
/** The sample line stays up this long after its last word starts (ms). */
const SAMPLE_HOLD_MS = 1100;
/** A blank pause before the animation starts again (ms). */
const SAMPLE_PAUSE_MS = 350;
/** Far enough apart that every entrance (800 ms at most) has finished. */
const SETTLED_GAP_MS = 1000;

/** A caption line of `words`, one said every `gapMs` from 0. */
export const sampleCue = (
  words: readonly string[],
  gapMs = SAMPLE_GAP_MS
): CaptionCue => {
  const timed = words.map((text, index) => ({
    text,
    start: index * gapMs,
    end: index * gapMs + gapMs * 0.85,
  }));
  return {
    text: words.join(" "),
    start: 0,
    end: Math.max(0, words.length - 1) * gapMs + SAMPLE_HOLD_MS,
    words: timed,
  };
};

/** Length of one loop of the sample animation, blank pause included (ms). */
export const sampleLoopMs = (cue: CaptionCue): number =>
  cue.end + SAMPLE_PAUSE_MS;

/** The sample frame at `elapsedMs` into the loop, or null in the pause. */
export const sampleFrameAt = (
  cue: CaptionCue,
  elapsedMs: number
): CaptionFrame | null => {
  const timeMs = elapsedMs % sampleLoopMs(cue);
  return timeMs < cue.end ? { cue, timeMs } : null;
};

/**
 * The still picture of a style: every entrance finished, a word in the middle
 * being said (so a highlight shows), or the last word when words come one at
 * a time.
 */
export const stillSampleFrame = (
  words: readonly string[],
  reveal: CaptionSettings["reveal"]
): CaptionFrame => {
  const cue = sampleCue(words, SETTLED_GAP_MS);
  const last = Math.max(0, words.length - 1);
  const active =
    reveal === "word" ? last : Math.min(last, Math.floor(words.length / 2));
  return { cue, timeMs: active * SETTLED_GAP_MS + SETTLED_GAP_MS - 1 };
};
