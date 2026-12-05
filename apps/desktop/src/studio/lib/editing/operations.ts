// Editing operations that work on any timeline object (main-track clip or
// track item): find, change segment and item properties, split at the
// playhead, delete, detach audio, replace and remove media. Adding new
// objects is `add.ts`. Pure; ids come from `context.createId`.

import {
  deleteMainClips,
  mainClipAt,
  mainClipStarts,
  splitMainClip,
  updateMainClip,
} from "@/studio/lib/editing/main-track";
import {
  type EditingContext,
  editMedia,
  editTracks,
  isStillSegment,
  mediaDurationOf,
  mediaKindOf,
  segmentHasPicture,
  segmentMediaId,
} from "@/studio/lib/editing/media";
import {
  patchSegment,
  type SegmentPatch,
  segmentDuration,
} from "@/studio/lib/editing/segments";
import {
  deleteItems,
  findItem,
  type ItemLocation,
  itemEnd,
  placeItem,
  splitItem,
  updateItem,
} from "@/studio/lib/editing/tracks";
import {
  type Clip,
  type ClipTransform,
  type ItemAnimation,
  type MediaItem,
  type MediaSegment,
  PRIMARY_MEDIA_ID,
  type ShapeStyle,
  type TextStyle,
  type TrackItem,
  type VideoEdit,
} from "@/studio/types";

export type TimelineObject =
  | { kind: "clip"; index: number; clip: Clip; start: number }
  | { kind: "item"; location: ItemLocation };

/** A clip or item by id. */
export const findObject = (
  edit: VideoEdit,
  id: string
): TimelineObject | null => {
  const index = edit.clips.findIndex((clip) => clip.id === id);
  if (index >= 0) {
    const start = mainClipStarts(edit.clips)[index];
    return { kind: "clip", index, clip: edit.clips[index], start };
  }
  const location = findItem(edit, id);
  return location ? { kind: "item", location } : null;
};

/** The media segment of a clip or media item; null for text and shapes. */
const segmentOf = (object: TimelineObject): MediaSegment | null => {
  if (object.kind === "clip") {
    return object.clip;
  }
  const { item } = object.location;
  return item.type === "media" ? item : null;
};

/** Output time an object starts at. */
const objectStart = (object: TimelineObject): number =>
  object.kind === "clip" ? object.start : object.location.item.start;

/** Output range an object covers, or null for an unknown id. */
export const objectRange = (
  edit: VideoEdit,
  id: string
): { start: number; end: number } | null => {
  const object = findObject(edit, id);
  if (!object) {
    return null;
  }
  if (object.kind === "clip") {
    return {
      start: object.start,
      end: object.start + segmentDuration(object.clip),
    };
  }
  const { item } = object.location;
  return { start: item.start, end: itemEnd(item) };
};

/**
 * Changes properties of a clip or media item (volume, fades, transform,
 * colour, reverse). Reverse is only taken for moving video.
 */
export const updateSegment = (
  edit: VideoEdit,
  id: string,
  patch: SegmentPatch
): VideoEdit => {
  const object = findObject(edit, id);
  const segment = object ? segmentOf(object) : null;
  if (!(object && segment)) {
    return edit;
  }
  const canReverse =
    mediaKindOf(edit, segmentMediaId(segment)) === "video" &&
    !isStillSegment(edit, segment);
  const { reversed, ...rest } = patch;
  const safePatch = canReverse || reversed === undefined ? patch : rest;
  if (object.kind === "clip") {
    return updateMainClip(edit, id, (clip) => patchSegment(clip, safePatch));
  }
  return updateItem(edit, id, (item) =>
    item.type === "media" ? patchSegment(item, safePatch) : item
  );
};

/** Position, size, rotation, opacity and crop of any picture on the timeline. */
export const setObjectTransform = (
  edit: VideoEdit,
  id: string,
  transform: ClipTransform
): VideoEdit => {
  const object = findObject(edit, id);
  if (object?.kind === "item" && object.location.item.type !== "media") {
    return updateItem(edit, id, (item) => ({ ...item, transform }));
  }
  return updateSegment(edit, id, { transform });
};

export interface ItemPatch {
  text?: Partial<TextStyle>;
  shape?: Partial<ShapeStyle>;
  /** Null removes the animation. */
  animationIn?: ItemAnimation | null;
  animationOut?: ItemAnimation | null;
}

const withAnimation = (
  item: TrackItem,
  key: "animationIn" | "animationOut",
  value: ItemAnimation | null | undefined
): TrackItem => {
  if (value === undefined) {
    return item;
  }
  const { [key]: _old, ...rest } = item;
  // Typewriter writes letters: it only makes sense on text.
  if (value === null || (value.type === "typewriter" && item.type !== "text")) {
    return rest as TrackItem;
  }
  return { ...item, [key]: value };
};

/** Text, shape and animation changes of an overlay item. */
export const patchItem = (
  edit: VideoEdit,
  itemId: string,
  patch: ItemPatch
): VideoEdit =>
  updateItem(edit, itemId, (item) => {
    let next: TrackItem = item;
    if (patch.text && next.type === "text") {
      next = { ...next, text: { ...next.text, ...patch.text } };
    }
    if (patch.shape && next.type === "shape") {
      next = { ...next, shape: { ...next.shape, ...patch.shape } };
    }
    next = withAnimation(next, "animationIn", patch.animationIn);
    return withAnimation(next, "animationOut", patch.animationOut);
  });

/**
 * Splits at an output time. With `ids`, each of those objects that the
 * time is inside is split; without, the main-track clip under the time.
 * Returns the ids of the new right-hand parts.
 */
export const splitAt = (
  edit: VideoEdit,
  context: EditingContext,
  outputMs: number,
  ids: readonly string[] = []
): { edit: VideoEdit; newIds: string[] } => {
  const newIds: string[] = [];
  if (ids.length === 0) {
    const split = splitMainClip(edit, context, outputMs);
    return { edit: split.edit, newIds: split.newId ? [split.newId] : [] };
  }
  let next = edit;
  for (const id of ids) {
    const object = findObject(next, id);
    let split: { edit: VideoEdit; newId: string | null } | null = null;
    if (object?.kind === "clip") {
      const under = mainClipAt(next.clips, outputMs);
      split =
        under?.clip.id === id ? splitMainClip(next, context, outputMs) : null;
    } else if (object) {
      split = splitItem(next, context, id, outputMs);
    }
    if (split?.newId) {
      next = split.edit;
      newIds.push(split.newId);
    }
  }
  return { edit: next, newIds };
};

/**
 * Deletes clips and items. The main track always closes up (it is
 * magnetic); with `ripple`, gaps on other tracks close too.
 */
export const deleteObjects = (
  edit: VideoEdit,
  ids: readonly string[],
  ripple = false
): VideoEdit => {
  const clipIds = new Set(edit.clips.map((clip) => clip.id));
  const mainIds = ids.filter((id) => clipIds.has(id));
  const itemIds = ids.filter((id) => !clipIds.has(id));
  const afterMain = mainIds.length > 0 ? deleteMainClips(edit, mainIds) : edit;
  return itemIds.length > 0
    ? deleteItems(afterMain, itemIds, ripple)
    : afterMain;
};

/** Media ids whose sound a segment carries: the recording's tracks, or the file itself. */
const soundSourcesOf = (
  edit: VideoEdit,
  context: EditingContext,
  segment: MediaSegment
): string[] => {
  if (
    segment.audioDetached ||
    segment.reversed ||
    isStillSegment(edit, segment)
  ) {
    return [];
  }
  const mediaId = segmentMediaId(segment);
  if (mediaId === PRIMARY_MEDIA_ID) {
    return [...context.primaryAudioMediaIds];
  }
  const asset = editMedia(edit).find((media) => media.id === mediaId);
  return asset?.kind === "video" && asset.hasAudio ? [mediaId] : [];
};

/**
 * "Detach audio": the sound of a clip or overlay video becomes items on
 * audio tracks at the same time (one per sound source of the recording),
 * and the picture plays silent from then on.
 */
export const detachAudio = (
  edit: VideoEdit,
  context: EditingContext,
  id: string
): { edit: VideoEdit; newIds: string[] } => {
  const object = findObject(edit, id);
  const segment = object ? segmentOf(object) : null;
  if (!(object && segment)) {
    return { edit, newIds: [] };
  }
  const sounds = soundSourcesOf(edit, context, segment);
  if (sounds.length === 0 || !segmentHasPicture(edit, segment)) {
    return { edit, newIds: [] };
  }
  const start = objectStart(object);
  const marked =
    object.kind === "clip"
      ? updateMainClip(edit, id, (clip) => ({ ...clip, audioDetached: true }))
      : updateItem(edit, id, (item) => ({ ...item, audioDetached: true }));
  let next = marked;
  const newIds: string[] = [];
  for (const mediaId of sounds) {
    const item: MediaItem = {
      id: context.createId(),
      type: "media",
      mediaId,
      start,
      sourceStart: segment.sourceStart,
      sourceEnd: segment.sourceEnd,
      speed: segment.speed,
      ...(segment.volume === undefined ? {} : { volume: segment.volume }),
      ...(segment.muted ? { muted: true } : {}),
      ...(segment.fadeInMs ? { fadeInMs: segment.fadeInMs } : {}),
      ...(segment.fadeOutMs ? { fadeOutMs: segment.fadeOutMs } : {}),
    };
    next = placeItem(next, context, item, { kind: "audio" }).edit;
    newIds.push(item.id);
  }
  return { edit: next, newIds };
};

/**
 * Puts other media in place of a clip's or item's media. It keeps its place
 * and length when the new media is long enough, and gets shorter when not;
 * freeze and reverse are dropped. Sound-only media cannot replace a picture.
 */
export const replaceMedia = (
  edit: VideoEdit,
  context: EditingContext,
  id: string,
  mediaId: string
): VideoEdit => {
  const object = findObject(edit, id);
  const kind = mediaKindOf(edit, mediaId);
  if (!(object && kind)) {
    return edit;
  }
  const replace = <T extends MediaSegment>(segment: T): T => {
    const length = segmentDuration(segment);
    const { freezeAtMs: _freeze, reversed: _reversed, ...rest } = segment;
    if (kind === "image") {
      return {
        ...rest,
        mediaId,
        sourceStart: 0,
        sourceEnd: length,
        speed: 1,
      } as T;
    }
    const available = mediaDurationOf(edit, context, mediaId);
    const sourceEnd = Math.min(available, length * segment.speed);
    return { ...rest, mediaId, sourceStart: 0, sourceEnd } as T;
  };
  if (object.kind === "clip") {
    if (kind === "audio") {
      return edit;
    }
    return updateMainClip(edit, id, (clip) => {
      const next = replace(clip);
      if (mediaId !== PRIMARY_MEDIA_ID) {
        return next;
      }
      const { mediaId: _primary, ...rest } = next;
      return rest;
    });
  }
  const { item, track } = object.location;
  if (item.type !== "media" || (track.kind === "overlay" && kind === "audio")) {
    return edit;
  }
  return updateItem(edit, id, (current) =>
    current.type === "media" ? replace(current) : current
  );
};

/**
 * Removes an asset from the bin with every clip and item that shows it, as
 * one change. The recording itself is not in the bin and cannot be removed.
 */
export const removeMedia = (edit: VideoEdit, mediaId: string): VideoEdit => {
  if (!editMedia(edit).some((asset) => asset.id === mediaId)) {
    return edit;
  }
  const uses = [
    ...edit.clips.filter((clip) => segmentMediaId(clip) === mediaId),
    ...editTracks(edit).flatMap((track) =>
      track.items.filter(
        (item) => item.type === "media" && item.mediaId === mediaId
      )
    ),
  ].map((object) => object.id);
  const cleared = deleteObjects(edit, uses);
  return {
    ...cleared,
    media: editMedia(cleared).filter((asset) => asset.id !== mediaId),
  };
};
