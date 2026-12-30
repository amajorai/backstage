// Bringing SOURCE time ranges of the recording back into the clip list: the
// opposite of `cut-plan.ts`, used by "Restore" in the transcript. Pure:
// unit-tested.
//
// Only the parts of a range that no clip plays yet come back. Each such gap
// joins the clip that ends where it starts (or starts where it ends), and two
// clips that the gap separated become one again when nothing else tells them
// apart. A gap that touches no clip becomes a new clip, placed after the clip
// before it in source time, so the restored words play where they were said.

import { mergeRanges } from "@/studio/ai/cut-plan";
import { isRecordingFootage } from "@/studio/lib/editing/media";
import { deepEqual } from "@/studio/lib/history";
import { MIN_CLIP_SOURCE_MS, type TimeRange } from "@/studio/lib/timeline";
import type { Clip } from "@/studio/types";

export interface RestorePlan {
  clips: Clip[];
  /** Source ranges that came back, merged. */
  restored: TimeRange[];
  /** Output time added, in ms. */
  addedOutputMs: number;
}

/** The parts of `range` that no recording clip shows. */
const uncoveredParts = (
  clips: readonly Clip[],
  range: TimeRange
): TimeRange[] => {
  const covered = mergeRanges(
    clips
      .filter(isRecordingFootage)
      .map((clip) => ({ start: clip.sourceStart, end: clip.sourceEnd }))
  );
  const parts: TimeRange[] = [];
  let cursor = range.start;
  for (const span of covered) {
    if (span.end <= cursor) {
      continue;
    }
    if (span.start >= range.end) {
      break;
    }
    if (span.start > cursor) {
      parts.push({ start: cursor, end: span.start });
    }
    cursor = Math.max(cursor, span.end);
  }
  if (cursor < range.end) {
    parts.push({ start: cursor, end: range.end });
  }
  return parts;
};

/**
 * True when two clips differ only in where they start and end. Fades at the
 * outer ends do not count: a cut leaves them there. A fade at the cut itself
 * was set by the user, unless both clips have the same ones (cuts made by an
 * older version copied them).
 */
const joinable = (left: Clip, right: Clip): boolean => {
  const {
    id: _leftId,
    sourceStart: _leftStart,
    sourceEnd: _leftEnd,
    transitionIn: _leftTransition,
    fadeInMs: leftFadeIn = 0,
    fadeOutMs: leftFadeOut = 0,
    ...leftRest
  } = left;
  const {
    id: _rightId,
    sourceStart: _rightStart,
    sourceEnd: _rightEnd,
    transitionIn: _rightTransition,
    fadeInMs: rightFadeIn = 0,
    fadeOutMs: rightFadeOut = 0,
    ...rightRest
  } = right;
  const plainCut = leftFadeOut === 0 && rightFadeIn === 0;
  const sameFades = leftFadeIn === rightFadeIn && leftFadeOut === rightFadeOut;
  return (plainCut || sameFades) && deepEqual(leftRest, rightRest);
};

/** One clip from the start of `left` to the end of `right`. */
const joined = (left: Clip, right: Clip): Clip => {
  const { fadeOutMs: _fadeOut, ...rest } = left;
  return {
    ...rest,
    sourceEnd: right.sourceEnd,
    ...(right.fadeOutMs === undefined ? {} : { fadeOutMs: right.fadeOutMs }),
  };
};

const findFootage = (
  clips: readonly Clip[],
  test: (clip: Clip) => boolean
): number => clips.findIndex((clip) => isRecordingFootage(clip) && test(clip));

/** The recording clip that ends last at or before `sourceMs`, or -1. */
const clipBefore = (clips: readonly Clip[], sourceMs: number): number => {
  let best = -1;
  for (const [index, clip] of clips.entries()) {
    if (
      isRecordingFootage(clip) &&
      clip.sourceEnd <= sourceMs &&
      (best < 0 || clip.sourceEnd > clips[best].sourceEnd)
    ) {
      best = index;
    }
  }
  return best;
};

/** The recording clip that starts first at or after `sourceMs`, or -1. */
const clipAfter = (clips: readonly Clip[], sourceMs: number): number => {
  let best = -1;
  for (const [index, clip] of clips.entries()) {
    if (
      isRecordingFootage(clip) &&
      clip.sourceStart >= sourceMs &&
      (best < 0 || clip.sourceStart < clips[best].sourceStart)
    ) {
      best = index;
    }
  }
  return best;
};

/** Fills one gap that no clip shows. Returns the clips and the speed used. */
const fillGap = (
  clips: Clip[],
  gap: TimeRange,
  createId: () => string
): { clips: Clip[]; speed: number } | null => {
  const ending = findFootage(clips, (clip) => clip.sourceEnd === gap.start);
  const starting = findFootage(clips, (clip) => clip.sourceStart === gap.end);
  if (ending >= 0) {
    const left = { ...clips[ending], sourceEnd: gap.end };
    const right = starting === ending + 1 ? clips[starting] : null;
    if (right && joinable(left, right)) {
      return {
        clips: [
          ...clips.slice(0, ending),
          joined(left, right),
          ...clips.slice(starting + 1),
        ],
        speed: left.speed,
      };
    }
    const next = [...clips];
    next[ending] = left;
    return { clips: next, speed: left.speed };
  }
  if (starting >= 0) {
    const next = [...clips];
    next[starting] = { ...clips[starting], sourceStart: gap.start };
    return { clips: next, speed: next[starting].speed };
  }
  if (gap.end - gap.start < MIN_CLIP_SOURCE_MS) {
    return null;
  }
  const before = clipBefore(clips, gap.start);
  const after = before < 0 ? clipAfter(clips, gap.end) : -1;
  const template = before >= 0 ? clips[before] : clips[after];
  if (!template) {
    return null;
  }
  const {
    transitionIn: _transition,
    fadeInMs: _fadeIn,
    fadeOutMs: _fadeOut,
    ...rest
  } = template;
  const clip: Clip = {
    ...rest,
    id: createId(),
    sourceStart: gap.start,
    sourceEnd: gap.end,
  };
  const at = before >= 0 ? before + 1 : after;
  return {
    clips: [...clips.slice(0, at), clip, ...clips.slice(at)],
    speed: clip.speed,
  };
};

/**
 * Brings the source ranges back into the video, clamped to the recording
 * (`0` to `sourceDurationMs`). Ranges that are already in the video change
 * nothing. The input clips are not changed.
 */
export const planRestore = (
  clips: readonly Clip[],
  ranges: readonly TimeRange[],
  sourceDurationMs: number,
  createId: () => string = () => crypto.randomUUID()
): RestorePlan => {
  let next = [...clips];
  const restored: TimeRange[] = [];
  let addedOutputMs = 0;
  const clamped = mergeRanges(
    ranges.map((range) => ({
      start: Math.max(0, range.start),
      end: Math.min(sourceDurationMs, range.end),
    }))
  );
  for (const range of clamped) {
    for (const gap of uncoveredParts(next, range)) {
      const filled = fillGap(next, gap, createId);
      if (!filled) {
        continue;
      }
      next = filled.clips;
      restored.push(gap);
      addedOutputMs += (gap.end - gap.start) / filled.speed;
    }
  }
  return { clips: next, restored: mergeRanges(restored), addedOutputMs };
};
