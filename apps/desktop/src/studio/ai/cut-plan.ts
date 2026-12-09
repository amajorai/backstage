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
    let firstPiece = true;
    const pushPiece = (start: number, end: number): void => {
      if (end - start < MIN_CLIP_SOURCE_MS) {
        removedOutputMs += (end - start) / clip.speed;
        return;
      }
      if (firstPiece) {
        result.push({ ...clip, sourceStart: start, sourceEnd: end });
      } else {
        // A transition belongs to the clip's first cut only; a piece left
        // over by a cut inside the clip starts with a plain cut.
        const { transitionIn: _transition, ...rest } = clip;
        result.push({
          ...rest,
          id: createId(),
          sourceStart: start,
          sourceEnd: end,
        });
      }
      firstPiece = false;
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
