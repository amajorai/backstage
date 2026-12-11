// The magnetic main track (`VideoEdit.clips`): clips play one after the
// other, so every change of a clip's length moves everything after it. Items
// on unlocked overlay and audio tracks that start after the change move with
// it (ripple, `shiftItems`). A locked main track refuses every edit. Pure.

import {
  type EditingContext,
  isStillSegment,
  mediaDurationOf,
  segmentMediaId,
} from "@/studio/lib/editing/media";
import {
  type SegmentEdge,
  segmentDuration,
  segmentSourceAt,
  setSegmentSpeed,
  splitSegment,
  trimSegment,
} from "@/studio/lib/editing/segments";
import { shiftItems } from "@/studio/lib/editing/tracks";
import { clamp } from "@/studio/lib/math";
import {
  type Clip,
  DEFAULT_FREEZE_DURATION_MS,
  MAX_TRANSITION_MS,
  MIN_ITEM_MS,
  MIN_TRANSITION_MS,
  type Transition,
  type VideoEdit,
} from "@/studio/types";

export const mainTrackDuration = (clips: readonly Clip[]): number => {
  let total = 0;
  for (const clip of clips) {
    total += segmentDuration(clip);
  }
  return total;
};

/** Output time at which each clip starts. */
export const mainClipStarts = (clips: readonly Clip[]): number[] => {
  const starts: number[] = [];
  let elapsed = 0;
  for (const clip of clips) {
    starts.push(elapsed);
    elapsed += segmentDuration(clip);
  }
  return starts;
};

export interface MainPosition {
  index: number;
  clip: Clip;
  /** Output time the clip starts at. */
  start: number;
  /** Output time since the clip started. */
  localMs: number;
}

/** The clip playing at an output time; null before 0 and from the end on. */
export const mainClipAt = (
  clips: readonly Clip[],
  outputMs: number
): MainPosition | null => {
  if (!(outputMs >= 0)) {
    return null;
  }
  let start = 0;
  for (const [index, clip] of clips.entries()) {
    const end = start + segmentDuration(clip);
    if (outputMs < end) {
      return { index, clip, start, localMs: outputMs - start };
    }
    start = end;
  }
  return null;
};

/** The clip boundary nearest to an output time, as an insert index. */
export const insertIndexAt = (
  clips: readonly Clip[],
  outputMs: number
): number => {
  const position = mainClipAt(clips, outputMs);
  if (!position) {
    return outputMs <= 0 ? 0 : clips.length;
  }
  const middle = position.start + segmentDuration(position.clip) / 2;
  return outputMs < middle ? position.index : position.index + 1;
};

/**
 * The longest transition into clip `index`: at most `MAX_TRANSITION_MS` and
 * as long as the shorter of its two clips. 0 for the first clip.
 */
export const transitionRoom = (
  clips: readonly Clip[],
  index: number
): number =>
  index <= 0 || index >= clips.length
    ? 0
    : Math.min(
        MAX_TRANSITION_MS,
        segmentDuration(clips[index - 1]),
        segmentDuration(clips[index])
      );

/**
 * Transitions shortened to fit their `transitionRoom`. The first clip has
 * none; a transition that cannot reach `MIN_TRANSITION_MS` is removed.
 */
export const fitTransitions = (clips: readonly Clip[]): Clip[] =>
  clips.map((clip, index) => {
    const { transitionIn, ...rest } = clip;
    if (!transitionIn) {
      return clip;
    }
    const room = transitionRoom(clips, index);
    if (room < MIN_TRANSITION_MS) {
      return rest;
    }
    const durationMs = clamp(transitionIn.durationMs, MIN_TRANSITION_MS, room);
    return durationMs === transitionIn.durationMs
      ? clip
      : { ...rest, transitionIn: { ...transitionIn, durationMs } };
  });

const isLocked = (edit: VideoEdit): boolean => edit.mainTrack?.locked === true;

const withClips = (edit: VideoEdit, clips: readonly Clip[]): VideoEdit => ({
  ...edit,
  clips: fitTransitions(clips),
});

/** Inserts clips before `index`; everything after moves right by their length. */
export const insertClips = (
  edit: VideoEdit,
  index: number,
  clips: readonly Clip[]
): VideoEdit => {
  if (isLocked(edit) || clips.length === 0) {
    return edit;
  }
  const at = clamp(Math.round(index), 0, edit.clips.length);
  const insertAt =
    mainClipStarts(edit.clips)[at] ?? mainTrackDuration(edit.clips);
  const next = [...edit.clips];
  next.splice(at, 0, ...clips);
  return shiftItems(withClips(edit, next), insertAt, mainTrackDuration(clips));
};

/** Moves a clip to another place in the order. Other tracks stay where they are. */
export const moveClip = (
  edit: VideoEdit,
  clipId: string,
  toIndex: number
): VideoEdit => {
  const from = edit.clips.findIndex((clip) => clip.id === clipId);
  if (isLocked(edit) || from < 0) {
    return edit;
  }
  const next = [...edit.clips];
  const [clip] = next.splice(from, 1);
  next.splice(clamp(Math.round(toIndex), 0, next.length), 0, clip);
  return withClips(edit, next);
};

/** Replaces one clip and ripples the change of its length. */
const replaceClip = (edit: VideoEdit, index: number, clip: Clip): VideoEdit => {
  const before = edit.clips[index];
  const oldEnd = mainClipStarts(edit.clips)[index] + segmentDuration(before);
  const next = [...edit.clips];
  next[index] = clip;
  return shiftItems(
    withClips(edit, next),
    oldEnd,
    segmentDuration(clip) - segmentDuration(before)
  );
};

const clipIndex = (edit: VideoEdit, clipId: string): number =>
  isLocked(edit) ? -1 : edit.clips.findIndex((clip) => clip.id === clipId);

/**
 * Replaces one clip (found by id) using `recipe`. A change of its length
 * ripples; transitions are fitted again.
 */
export const updateMainClip = (
  edit: VideoEdit,
  clipId: string,
  recipe: (clip: Clip) => Clip
): VideoEdit => {
  const index = clipIndex(edit, clipId);
  if (index < 0) {
    return edit;
  }
  const clip = edit.clips[index];
  const next = recipe(clip);
  return next === clip ? edit : replaceClip(edit, index, next);
};

/**
 * Moves the start or end edge of a clip by `deltaMs` of output time. The
 * clip stays magnetic (its left edge never moves on the timeline); its
 * length changes and everything after it follows.
 */
export const trimMainClip = (
  edit: VideoEdit,
  context: EditingContext,
  clipId: string,
  edge: SegmentEdge,
  deltaMs: number
): VideoEdit => {
  const index = clipIndex(edit, clipId);
  if (index < 0) {
    return edit;
  }
  const clip = edit.clips[index];
  const trimmed = trimSegment(
    clip,
    edge,
    deltaMs,
    mediaDurationOf(edit, context, segmentMediaId(clip)),
    isStillSegment(edit, clip)
  );
  return trimmed === clip ? edit : replaceClip(edit, index, trimmed);
};

/**
 * Sets a clip's source range directly (source ms of its media), clamped to
 * the media. Used by handles that drag in source time.
 */
export const setMainClipRange = (
  edit: VideoEdit,
  context: EditingContext,
  clipId: string,
  sourceStart: number,
  sourceEnd: number
): VideoEdit => {
  const index = clipIndex(edit, clipId);
  if (index < 0 || Number.isNaN(sourceStart) || Number.isNaN(sourceEnd)) {
    return edit;
  }
  const clip = edit.clips[index];
  const mediaEnd = mediaDurationOf(edit, context, segmentMediaId(clip));
  const minSource = MIN_ITEM_MS * clip.speed;
  const start = clamp(sourceStart, 0, Math.max(0, mediaEnd - minSource));
  const end = clamp(
    sourceEnd,
    start + minSource,
    Math.max(start + minSource, mediaEnd)
  );
  return replaceClip(edit, index, {
    ...clip,
    sourceStart: start,
    sourceEnd: end,
  });
};

export const setMainClipSpeed = (
  edit: VideoEdit,
  clipId: string,
  speed: number
): VideoEdit => {
  const index = clipIndex(edit, clipId);
  if (index < 0) {
    return edit;
  }
  const clip = edit.clips[index];
  const next = setSegmentSpeed(clip, speed, isStillSegment(edit, clip));
  return next === clip ? edit : replaceClip(edit, index, next);
};

/** Removes clips; the main track closes up and later items follow. */
export const deleteMainClips = (
  edit: VideoEdit,
  clipIds: readonly string[]
): VideoEdit => {
  if (isLocked(edit)) {
    return edit;
  }
  const doomed = new Set(clipIds);
  const starts = mainClipStarts(edit.clips);
  let next = edit;
  // Last clip first, so the spans of earlier clips stay where they were.
  for (let index = edit.clips.length - 1; index >= 0; index--) {
    const clip = edit.clips[index];
    if (!doomed.has(clip.id)) {
      continue;
    }
    const length = segmentDuration(clip);
    next = shiftItems(
      { ...next, clips: next.clips.filter((other) => other.id !== clip.id) },
      starts[index] + length,
      -length
    );
  }
  return next === edit ? edit : withClips(next, next.clips);
};

/** Splits the clip under an output time. The new right part has no transition. */
export const splitMainClip = (
  edit: VideoEdit,
  context: EditingContext,
  outputMs: number
): { edit: VideoEdit; newId: string | null } => {
  const position = isLocked(edit) ? null : mainClipAt(edit.clips, outputMs);
  if (!position) {
    return { edit, newId: null };
  }
  const parts = splitSegment(
    position.clip,
    position.localMs,
    isStillSegment(edit, position.clip)
  );
  if (!parts) {
    return { edit, newId: null };
  }
  const newId = context.createId();
  const { transitionIn: _transition, ...right } = parts[1];
  const next = [...edit.clips];
  next.splice(position.index, 1, parts[0], { ...right, id: newId });
  return { edit: withClips(edit, next), newId };
};

/**
 * Freeze frame: holds the frame under the playhead for `durationMs`. The
 * clip is split there and a still clip of that frame goes in between; at a
 * clip's first or last moment the still goes before or after it. Images and
 * freeze frames themselves cannot be frozen.
 */
export const freezeFrame = (
  edit: VideoEdit,
  context: EditingContext,
  outputMs: number,
  durationMs: number = DEFAULT_FREEZE_DURATION_MS
): { edit: VideoEdit; newId: string | null } => {
  const position = isLocked(edit) ? null : mainClipAt(edit.clips, outputMs);
  if (!position || isStillSegment(edit, position.clip)) {
    return { edit, newId: null };
  }
  const { clip, localMs, index } = position;
  const length = Math.max(MIN_ITEM_MS, durationMs);
  const still: Clip = {
    id: context.createId(),
    ...(clip.mediaId === undefined ? {} : { mediaId: clip.mediaId }),
    sourceStart: 0,
    sourceEnd: length,
    speed: 1,
    freezeAtMs: segmentSourceAt(clip, localMs, false),
    ...(clip.transform ? { transform: clip.transform } : {}),
    ...(clip.adjust ? { adjust: clip.adjust } : {}),
    ...(clip.filter ? { filter: clip.filter } : {}),
  };
  const split = splitMainClip(edit, context, outputMs);
  let insertAt = index;
  if (split.newId) {
    insertAt = index + 1;
  } else if (localMs >= segmentDuration(clip) / 2) {
    insertAt = index + 1;
  }
  return {
    edit: insertClips(split.edit, insertAt, [still]),
    newId: still.id,
  };
};

/** Sets or removes (null) the transition into a clip. The first clip takes none. */
export const setTransition = (
  edit: VideoEdit,
  clipId: string,
  transition: Transition | null
): VideoEdit => {
  const index = clipIndex(edit, clipId);
  if (index <= 0) {
    return edit;
  }
  const next = [...edit.clips];
  const { transitionIn: _old, ...rest } = next[index];
  next[index] = transition ? { ...rest, transitionIn: transition } : rest;
  return withClips(edit, next);
};
