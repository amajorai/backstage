// Cutting SOURCE time ranges (silences, filler words, deleted words) out of
// the clip list. Pure: unit-tested.
//
// Ranges are in source time, so a range lands in the right place whatever
// the clips' trims and speeds are: a clip at 2x that keeps source 0 to 10 s
// loses source 4 to 5 s, which is output 2 to 2.5 s of that clip. Only
// clips that play the recording forward are cut; other media, freeze frames
// and reversed clips on the main track stay as they are.

import { isRecordingFootage } from "@/studio/lib/editing/media";
import { MIN_CLIP_SOURCE_MS, type TimeRange } from "@/studio/lib/timeline";
import type { Clip } from "@/studio/types";

export interface CutPlan {
  clips: Clip[];
  /** Source ranges that removed something from the video, merged. */
  applied: TimeRange[];
  /** How many of the (merged) requested ranges removed something. */
  count: number;
  /** Output time removed, in ms. */
  removedOutputMs: number;
}

/** Sorts ranges and merges the ones that overlap or touch. */
export const mergeRanges = (ranges: readonly TimeRange[]): TimeRange[] => {
  const sorted = ranges
    .filter((range) => range.end > range.start)
    .map((range) => ({ start: range.start, end: range.end }))
    .sort((a, b) => a.start - b.start);
  const merged: TimeRange[] = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else {
      merged.push(range);
    }
  }
  return merged;
};

/**
 * The part of the ranges that is still in the video (inside a clip), clipped
 * to the clips. Used to count and draw what a cut would remove.
 */
export const visibleRanges = (
  clips: readonly Clip[],
  ranges: readonly TimeRange[]
): TimeRange[] => {
  const result: TimeRange[] = [];
  for (const range of mergeRanges(ranges)) {
    for (const clip of clips) {
      if (!isRecordingFootage(clip)) {
        continue;
      }
      const start = Math.max(range.start, clip.sourceStart);
      const end = Math.min(range.end, clip.sourceEnd);
      if (end > start) {
        result.push({ start, end });
      }
    }
  }
  return result;
};

/**
 * One clip in the pieces that are left of it. The first piece keeps the id,
 * the transition and the fade in, the last one the fade out: at the cuts
 * between them the sound does not fade.
 */
const clipPieces = (
  clip: Clip,
  pieces: readonly TimeRange[],
  createId: () => string
): Clip[] =>
  pieces.map(({ start, end }, index) => {
    const { id, transitionIn, fadeInMs, fadeOutMs, ...rest } = clip;
    const isFirst = index === 0;
    const isLast = index === pieces.length - 1;
    return {
      ...rest,
      id: isFirst ? id : createId(),
      sourceStart: start,
      sourceEnd: end,
      ...(isFirst && transitionIn ? { transitionIn } : {}),
      ...(isFirst && fadeInMs !== undefined ? { fadeInMs } : {}),
      ...(isLast && fadeOutMs !== undefined ? { fadeOutMs } : {}),
    };
  });

/**
 * Removes the source ranges from the clips. A clip that a range splits keeps
 * its id and its transition for the first piece; later pieces get new ids
 * and no transition. Pieces shorter than
 * `MIN_CLIP_SOURCE_MS` are dropped with the cut. Speeds are kept. When the
 * cut would leave no clip at all, nothing is cut.
 */
export const planCuts = (
  clips: readonly Clip[],
  ranges: readonly TimeRange[],
  createId: () => string = () => crypto.randomUUID()
): CutPlan => {
  const cuts = mergeRanges(ranges);
  const result: Clip[] = [];
  const applied: TimeRange[] = [];
  const used = new Set<number>();
  let removedOutputMs = 0;

  for (const clip of clips) {
    if (!isRecordingFootage(clip)) {
      result.push(clip);
      continue;
    }
    let pieceStart = clip.sourceStart;
    const pieces: TimeRange[] = [];
    const pushPiece = (start: number, end: number): void => {
      if (end - start < MIN_CLIP_SOURCE_MS) {
        removedOutputMs += (end - start) / clip.speed;
        return;
      }
      pieces.push({ start, end });
    };
    for (const [cutIndex, cut] of cuts.entries()) {
      const start = Math.max(cut.start, pieceStart);
      const end = Math.min(cut.end, clip.sourceEnd);
      if (end <= start) {
        continue;
      }
      pushPiece(pieceStart, start);
      applied.push({ start, end });
      used.add(cutIndex);
      removedOutputMs += (end - start) / clip.speed;
      pieceStart = end;
    }
    pushPiece(pieceStart, clip.sourceEnd);
    result.push(...clipPieces(clip, pieces, createId));
  }

  if (result.length === 0) {
    return { clips: [...clips], applied: [], count: 0, removedOutputMs: 0 };
  }
  return {
    clips: result,
    applied: mergeRanges(applied),
    count: used.size,
    removedOutputMs,
  };
};
