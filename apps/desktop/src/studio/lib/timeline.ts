// Clip timeline: maps between source time (the raw recording) and output time
// (the edited video). Every function is pure and returns a new array.
//
// Schema 3 main tracks can mix the recording with other media, freeze frames
// and reversed clips, in any order (`lib/editing/` edits them). The mappings
// from recording time to output time below only match clips that play the
// recording forward (`isRecordingFootage`); every clip still counts for the
// output position. A v2 project has only such clips, in source order.

import { isRecordingFootage } from "@/studio/lib/editing/media";
import { clamp } from "@/studio/lib/math";
import { type Clip, MAX_CLIP_SPEED, MIN_CLIP_SPEED } from "@/studio/types";

/** Shortest clip the editor keeps, in source milliseconds. */
export const MIN_CLIP_SOURCE_MS = 50;

export interface SourcePosition {
  clipIndex: number;
  clip: Clip;
  sourceMs: number;
}

export interface TimeRange {
  start: number;
  end: number;
}

export const clipOutputDuration = (clip: Clip): number =>
  (clip.sourceEnd - clip.sourceStart) / clip.speed;

export const outputDuration = (clips: readonly Clip[]): number => {
  let total = 0;
  for (const clip of clips) {
    total += clipOutputDuration(clip);
  }
  return total;
};

/** Output time at which the clip at `index` starts. */
export const clipOutputStart = (
  clips: readonly Clip[],
  index: number
): number => {
  let start = 0;
  for (let i = 0; i < index && i < clips.length; i++) {
    start += clipOutputDuration(clips[i]);
  }
  return start;
};

/**
 * Sorts clips by source time, clamps them to the source and to the legal speed
 * range, removes overlaps (a later clip gives way to an earlier one) and drops
 * clips that end up shorter than `MIN_CLIP_SOURCE_MS`.
 */
export const normalizeClips = (
  clips: readonly Clip[],
  sourceDurationMs: number
): Clip[] => {
  const sorted = [...clips].sort((a, b) => a.sourceStart - b.sourceStart);
  const result: Clip[] = [];
  let cursor = 0;
  for (const clip of sorted) {
    const sourceStart = clamp(clip.sourceStart, cursor, sourceDurationMs);
    const sourceEnd = clamp(clip.sourceEnd, sourceStart, sourceDurationMs);
    if (sourceEnd - sourceStart < MIN_CLIP_SOURCE_MS) {
      continue;
    }
    const speed = clamp(
      Number.isFinite(clip.speed) ? clip.speed : 1,
      MIN_CLIP_SPEED,
      MAX_CLIP_SPEED
    );
    result.push({ ...clip, sourceStart, sourceEnd, speed });
    cursor = sourceEnd;
  }
  return result;
};

/**
 * Source position shown at an output time. Times before the start clamp to the
 * first frame and times past the end clamp to the last frame of the last clip.
 * Returns null only when there are no clips.
 */
export const outputToSource = (
  clips: readonly Clip[],
  outputMs: number
): SourcePosition | null => {
  if (clips.length === 0) {
    return null;
  }
  let elapsed = 0;
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const duration = clipOutputDuration(clip);
    if (outputMs < elapsed + duration) {
      const local = Math.max(0, outputMs - elapsed);
      return {
        clipIndex: i,
        clip,
        sourceMs: clip.sourceStart + local * clip.speed,
      };
    }
    elapsed += duration;
  }
  const lastIndex = clips.length - 1;
  const last = clips[lastIndex];
  return { clipIndex: lastIndex, clip: last, sourceMs: last.sourceEnd };
};

/** Output time of a source time, or null when that moment was cut out. */
export const sourceToOutput = (
  clips: readonly Clip[],
  sourceMs: number
): number | null => {
  let elapsed = 0;
  for (const clip of clips) {
    const covers = sourceMs >= clip.sourceStart && sourceMs <= clip.sourceEnd;
    if (covers && isRecordingFootage(clip)) {
      return elapsed + (sourceMs - clip.sourceStart) / clip.speed;
    }
    elapsed += clipOutputDuration(clip);
  }
  return null;
};

/**
 * Like `sourceToOutput`, but a moment inside a cut snaps forward to the start
 * of the next kept clip (or to the end of the video after the last clip).
 */
export const sourceToOutputSnapped = (
  clips: readonly Clip[],
  sourceMs: number
): number => {
  let elapsed = 0;
  for (const clip of clips) {
    if (!isRecordingFootage(clip)) {
      elapsed += clipOutputDuration(clip);
      continue;
    }
    if (sourceMs < clip.sourceStart) {
      return elapsed;
    }
    if (sourceMs <= clip.sourceEnd) {
      return elapsed + (sourceMs - clip.sourceStart) / clip.speed;
    }
    elapsed += clipOutputDuration(clip);
  }
  return elapsed;
};

/**
 * Output-time spans that show the source interval `[sourceStart, sourceEnd]`.
 * One span per clip the interval touches; empty when it was cut out entirely.
 * Used to draw zoom segments (stored in source time) on the output timeline.
 */
export const sourceRangeToOutputRanges = (
  clips: readonly Clip[],
  sourceStart: number,
  sourceEnd: number
): TimeRange[] => {
  const ranges: TimeRange[] = [];
  let elapsed = 0;
  for (const clip of clips) {
    const from = Math.max(sourceStart, clip.sourceStart);
    const to = Math.min(sourceEnd, clip.sourceEnd);
    if (to > from && isRecordingFootage(clip)) {
      ranges.push({
        start: elapsed + (from - clip.sourceStart) / clip.speed,
        end: elapsed + (to - clip.sourceStart) / clip.speed,
      });
    }
    elapsed += clipOutputDuration(clip);
  }
  return ranges;
};

/**
 * The part of a clip before a cut inside it: it keeps the clip's id, the
 * transition into it and its fade in. The sound does not fade at the cut.
 */
const headOf = (clip: Clip, sourceEnd: number): Clip => {
  const { fadeOutMs: _fadeOut, ...rest } = clip;
  return { ...rest, sourceEnd };
};

/** The part of a clip after a cut inside it: it keeps the fade out only. */
const tailOf = (clip: Clip, sourceStart: number, id: string): Clip => {
  const { fadeInMs: _fadeIn, transitionIn: _transition, ...rest } = clip;
  return { ...rest, id, sourceStart };
};

/**
 * Splits the clip under an output time in two. Returns the same clips when the
 * split point is closer than `MIN_CLIP_SOURCE_MS` to an edge of its clip.
 */
export const splitAtOutput = (
  clips: readonly Clip[],
  outputMs: number,
  createId: () => string = () => crypto.randomUUID()
): Clip[] => {
  const position = outputToSource(clips, outputMs);
  if (!position) {
    return [...clips];
  }
  const { clip, clipIndex, sourceMs } = position;
  const tooCloseToStart = sourceMs - clip.sourceStart < MIN_CLIP_SOURCE_MS;
  const tooCloseToEnd = clip.sourceEnd - sourceMs < MIN_CLIP_SOURCE_MS;
  if (tooCloseToStart || tooCloseToEnd) {
    return [...clips];
  }
  return [
    ...clips.slice(0, clipIndex),
    headOf(clip, sourceMs),
    tailOf(clip, sourceMs, createId()),
    ...clips.slice(clipIndex + 1),
  ];
};

/** Removes a clip. The last remaining clip is never removed. */
export const removeClip = (clips: readonly Clip[], clipId: string): Clip[] => {
  if (clips.length <= 1) {
    return [...clips];
  }
  return clips.filter((clip) => clip.id !== clipId);
};

/**
 * Moves the start of a clip. The new start is kept between the end of the
 * previous clip and `MIN_CLIP_SOURCE_MS` before the clip's own end.
 */
export const trimClipStart = (
  clips: readonly Clip[],
  clipId: string,
  sourceStart: number
): Clip[] =>
  clips.map((clip, index) => {
    // NaN passes through clamp, so it is refused here: the clip stays as it was.
    if (clip.id !== clipId || Number.isNaN(sourceStart)) {
      return clip;
    }
    const min = index > 0 ? clips[index - 1].sourceEnd : 0;
    const max = clip.sourceEnd - MIN_CLIP_SOURCE_MS;
    return {
      ...clip,
      sourceStart: clamp(sourceStart, min, Math.max(min, max)),
    };
  });

/**
 * Moves the end of a clip. The new end is kept between `MIN_CLIP_SOURCE_MS`
 * after the clip's own start and the start of the next clip (or the end of the
 * source for the last clip).
 */
export const trimClipEnd = (
  clips: readonly Clip[],
  clipId: string,
  sourceEnd: number,
  sourceDurationMs: number
): Clip[] =>
  clips.map((clip, index) => {
    if (clip.id !== clipId || Number.isNaN(sourceEnd)) {
      return clip;
    }
    const max =
      index < clips.length - 1
        ? clips[index + 1].sourceStart
        : sourceDurationMs;
    const min = clip.sourceStart + MIN_CLIP_SOURCE_MS;
    return { ...clip, sourceEnd: clamp(sourceEnd, Math.min(min, max), max) };
  });

export const setClipSpeed = (
  clips: readonly Clip[],
  clipId: string,
  speed: number
): Clip[] =>
  clips.map((clip) =>
    clip.id === clipId && !Number.isNaN(speed)
      ? { ...clip, speed: clamp(speed, MIN_CLIP_SPEED, MAX_CLIP_SPEED) }
      : clip
  );

/**
 * Cuts the output interval `[outputStart, outputEnd]` out of the video. Clips
 * fully inside it are removed and clips it touches are shortened. Returns the
 * same clips when the cut would leave nothing.
 */
export const removeOutputRange = (
  clips: readonly Clip[],
  outputStart: number,
  outputEnd: number,
  createId: () => string = () => crypto.randomUUID()
): Clip[] => {
  const from = Math.max(0, Math.min(outputStart, outputEnd));
  const to = Math.max(outputStart, outputEnd);
  const result: Clip[] = [];
  let elapsed = 0;
  for (const clip of clips) {
    const duration = clipOutputDuration(clip);
    const clipStart = elapsed;
    const clipEnd = elapsed + duration;
    elapsed = clipEnd;
    if (to <= clipStart || from >= clipEnd) {
      result.push(clip);
      continue;
    }
    const cutSourceStart =
      clip.sourceStart + Math.max(0, from - clipStart) * clip.speed;
    const cutSourceEnd =
      clip.sourceStart + Math.min(duration, to - clipStart) * clip.speed;
    const keepsHead = cutSourceStart - clip.sourceStart >= MIN_CLIP_SOURCE_MS;
    const keepsTail = clip.sourceEnd - cutSourceEnd >= MIN_CLIP_SOURCE_MS;
    if (keepsHead && keepsTail) {
      result.push(headOf(clip, cutSourceStart));
      result.push(tailOf(clip, cutSourceEnd, createId()));
    } else if (keepsHead) {
      result.push({ ...clip, sourceEnd: cutSourceStart });
    } else if (keepsTail) {
      result.push({ ...clip, sourceStart: cutSourceEnd });
    }
  }
  return result.length > 0 ? result : [...clips];
};
