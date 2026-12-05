// Snapping while dragging on the timeline: the times an edge or the playhead
// is pulled to (start, playhead, clip boundaries, item edges), and the snap
// itself. Pure. The threshold is in output milliseconds; the timeline turns
// its pixel threshold into time with the current zoom.

import {
  mainClipStarts,
  mainTrackDuration,
} from "@/studio/lib/editing/main-track";
import { editTracks } from "@/studio/lib/editing/media";
import { itemEnd } from "@/studio/lib/editing/tracks";
import type { VideoEdit } from "@/studio/types";

/** Pixels within which a dragged edge snaps (the UI divides by px per ms). */
export const SNAP_THRESHOLD_PX = 8;

/**
 * Times an edge can snap to, sorted and without repeats. Objects in
 * `excludeIds` (the ones being dragged) give none.
 */
export const snapPoints = (
  edit: VideoEdit,
  playheadMs: number,
  excludeIds: readonly string[] = []
): number[] => {
  const excluded = new Set(excludeIds);
  const points = new Set<number>([0, playheadMs]);
  const starts = mainClipStarts(edit.clips);
  for (const [index, clip] of edit.clips.entries()) {
    if (!excluded.has(clip.id)) {
      points.add(starts[index]);
    }
  }
  points.add(mainTrackDuration(edit.clips));
  for (const track of editTracks(edit)) {
    for (const item of track.items) {
      if (!excluded.has(item.id)) {
        points.add(item.start);
        points.add(itemEnd(item));
      }
    }
  }
  return [...points].filter(Number.isFinite).sort((a, b) => a - b);
};

export interface SnapResult {
  /** The time to use: the snap point, or the time as it was. */
  timeMs: number;
  /** The point it snapped to, for the snap guide; null when it did not snap. */
  snappedTo: number | null;
}

/** Pulls a time to the nearest point within `thresholdMs`. */
export const snapTime = (
  timeMs: number,
  points: readonly number[],
  thresholdMs: number
): SnapResult => {
  let best: number | null = null;
  for (const point of points) {
    const distance = Math.abs(point - timeMs);
    if (
      distance <= thresholdMs &&
      (best === null || distance < Math.abs(best - timeMs))
    ) {
      best = point;
    }
  }
  return { timeMs: best ?? timeMs, snappedTo: best };
};

/**
 * Snaps a dragged span of `lengthMs` that would start at `startMs`: either
 * edge may snap, the nearer one wins. Returns the start to use.
 */
export const snapSpan = (
  startMs: number,
  lengthMs: number,
  points: readonly number[],
  thresholdMs: number
): SnapResult => {
  const head = snapTime(startMs, points, thresholdMs);
  const tail = snapTime(startMs + lengthMs, points, thresholdMs);
  const headDistance =
    head.snappedTo === null
      ? Number.POSITIVE_INFINITY
      : Math.abs(head.timeMs - startMs);
  const tailDistance =
    tail.snappedTo === null
      ? Number.POSITIVE_INFINITY
      : Math.abs(tail.timeMs - (startMs + lengthMs));
  if (head.snappedTo === null && tail.snappedTo === null) {
    return { timeMs: startMs, snappedTo: null };
  }
  return headDistance <= tailDistance
    ? head
    : { timeMs: tail.timeMs - lengthMs, snappedTo: tail.snappedTo };
};
