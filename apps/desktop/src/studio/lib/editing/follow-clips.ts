// Titles and other items on the overlay and audio tracks sit at an output
// time. When the clips change (cut, trim, speed, delete, restore), the moment
// an item was placed on plays at another output time, or not at all. This
// moves every item along with the picture it starts on. Pure.

import {
  mainClipAt,
  mainClipStarts,
  mainTrackDuration,
} from "@/studio/lib/editing/main-track";
import { isRecordingFootage } from "@/studio/lib/editing/media";
import { segmentDuration } from "@/studio/lib/editing/segments";
import { settleItems } from "@/studio/lib/editing/tracks";
import type { Clip, Track, VideoEdit } from "@/studio/types";

/** Smaller moves are rounding of the clip lengths: the item stays put. */
const SAME_TIME_MS = 0.5;

const covers = (clip: Clip, sourceMs: number): boolean =>
  isRecordingFootage(clip) &&
  sourceMs >= clip.sourceStart &&
  sourceMs < clip.sourceEnd;

/** Maps an output time of `before` to the same moment in `after`. */
const outputTimeMap = (
  before: readonly Clip[],
  after: readonly Clip[]
): ((outputMs: number) => number) => {
  const beforeIds = new Set(before.map((clip) => clip.id));
  const beforeEnd = mainTrackDuration(before);
  const afterEnd = mainTrackDuration(after);
  const afterStarts = mainClipStarts(after);

  /** The clip itself, or a piece that a cut or split made (it has a new id). */
  const isPieceOf = (clip: Clip, original: Clip): boolean =>
    clip.id === original.id || !beforeIds.has(clip.id);

  /** Where a recording moment plays now, or null when it was cut out. */
  const footageTime = (original: Clip, sourceMs: number): number | null => {
    const tests = [
      (clip: Clip) => clip.id === original.id,
      (clip: Clip) => isPieceOf(clip, original),
      // Restoring words joins clips, so another clip can have the moment now.
      () => true,
    ];
    for (const test of tests) {
      const index = after.findIndex(
        (clip) => test(clip) && covers(clip, sourceMs)
      );
      if (index >= 0) {
        const clip = after[index];
        return afterStarts[index] + (sourceMs - clip.sourceStart) / clip.speed;
      }
    }
    // The moment is gone: the first piece of the clip that plays after it.
    let next = -1;
    for (const [index, clip] of after.entries()) {
      if (
        isPieceOf(clip, original) &&
        isRecordingFootage(clip) &&
        clip.sourceStart > sourceMs &&
        clip.sourceStart < original.sourceEnd &&
        (next < 0 || clip.sourceStart < after[next].sourceStart)
      ) {
        next = index;
      }
    }
    return next < 0 ? null : afterStarts[next];
  };

  /** Images, freeze frames and other media: the same share of the clip. */
  const otherTime = (original: Clip, localMs: number): number | null => {
    const index = after.findIndex((clip) => clip.id === original.id);
    if (index < 0) {
      return null;
    }
    const clip = after[index];
    const local = (localMs * original.speed) / clip.speed;
    return afterStarts[index] + Math.min(local, segmentDuration(clip));
  };

  const timeOf = (clip: Clip, localMs: number): number | null =>
    isRecordingFootage(clip)
      ? footageTime(clip, clip.sourceStart + localMs * clip.speed)
      : otherTime(clip, localMs);

  return (outputMs) => {
    const position = mainClipAt(before, outputMs);
    if (!position) {
      // An end card keeps its distance to the end of the video.
      return outputMs < 0 ? outputMs : afterEnd + (outputMs - beforeEnd);
    }
    const time = timeOf(position.clip, position.localMs);
    if (time !== null) {
      return time;
    }
    // Nothing of the clip is left after that moment: the next clip's start.
    for (let index = position.index + 1; index < before.length; index++) {
      const start = timeOf(before[index], 0);
      if (start !== null) {
        return start;
      }
    }
    return afterEnd;
  };
};

/**
 * `edit` with `clips` on the main track, and every item on an unlocked track
 * moved to where the picture it starts on plays now. Items keep their length;
 * one that would overlap the item before it starts right after it. An item
 * whose picture was cut out goes to what plays next.
 *
 * `from` is the edit the items' places are read from: `edit` itself, or the
 * edit before a run of clip edits (a trim drag). See `clipActions` in
 * `stores/video-editor-edits.ts`.
 */
export const followClips = (
  edit: VideoEdit,
  clips: readonly Clip[],
  from: Pick<VideoEdit, "clips" | "tracks"> = edit
): VideoEdit => {
  const next: VideoEdit = { ...edit, clips: [...clips] };
  if (!from.tracks) {
    return next;
  }
  const timeAfter = outputTimeMap(from.clips, clips);
  const tracks = from.tracks.map((track): Track => {
    if (track.locked) {
      return track;
    }
    let moved = false;
    const items = track.items.map((item) => {
      const start = timeAfter(item.start);
      if (Math.abs(start - item.start) < SAME_TIME_MS) {
        return item;
      }
      moved = true;
      return { ...item, start: Math.round(start) };
    });
    return moved ? { ...track, items: settleItems(items) } : track;
  });
  return { ...next, tracks };
};
