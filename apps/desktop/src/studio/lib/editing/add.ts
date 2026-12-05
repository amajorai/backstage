// Adding to the timeline: media from the bin (main track, overlay or audio
// track), text, shapes, and importing assets straight onto the timeline.
// Pure; ids come from `context.createId`.

import { insertClips, insertIndexAt } from "@/studio/lib/editing/main-track";
import {
  addMediaAssets,
  type EditingContext,
  mediaDurationOf,
  mediaKindOf,
} from "@/studio/lib/editing/media";
import { objectRange } from "@/studio/lib/editing/operations";
import { placeItem } from "@/studio/lib/editing/tracks";
import {
  type Clip,
  DEFAULT_IMAGE_DURATION_MS,
  DEFAULT_OVERLAY_SCALE,
  DEFAULT_TEXT_DURATION_MS,
  DEFAULT_TEXT_STYLE,
  DEFAULT_TRANSFORM,
  defaultShapeStyle,
  type MediaAsset,
  type MediaItem,
  type MediaSegment,
  PRIMARY_MEDIA_ID,
  type ShapeKind,
  type TextStyle,
  type VideoEdit,
} from "@/studio/types";

/** A segment over the whole media; an image gets `DEFAULT_IMAGE_DURATION_MS`. */
export const segmentForMedia = (
  edit: VideoEdit,
  context: EditingContext,
  mediaId: string
): MediaSegment | null => {
  const kind = mediaKindOf(edit, mediaId);
  if (!kind) {
    return null;
  }
  if (kind === "image") {
    return {
      mediaId,
      sourceStart: 0,
      sourceEnd: DEFAULT_IMAGE_DURATION_MS,
      speed: 1,
    };
  }
  const durationMs = mediaDurationOf(edit, context, mediaId);
  if (!(durationMs > 0 && Number.isFinite(durationMs))) {
    return null;
  }
  return { mediaId, sourceStart: 0, sourceEnd: durationMs, speed: 1 };
};

/** Where new media goes: the main track, or a free spot on an overlay or audio track. */
export type InsertTarget =
  | { track: "main"; atMs: number }
  | { track: "overlay" | "audio"; atMs: number; trackId?: string };

export interface Added {
  edit: VideoEdit;
  /** Id of the new clip or item, null when nothing was added. */
  newId: string | null;
}

/**
 * Puts media from the bin on the timeline. Pictures go on the main track at
 * the clip boundary nearest `atMs`, or as an overlay at `atMs`; sound-only
 * media always goes on an audio track. A video dropped on an audio track
 * adds its sound only.
 */
export const addMediaToTimeline = (
  edit: VideoEdit,
  context: EditingContext,
  mediaId: string,
  target: InsertTarget
): Added => {
  const segment = segmentForMedia(edit, context, mediaId);
  if (!segment) {
    return { edit, newId: null };
  }
  const id = context.createId();
  const kind = mediaKindOf(edit, mediaId);
  const atMs = Math.max(0, target.atMs);
  if (target.track === "main" && kind !== "audio") {
    // A v2-style clip of the recording keeps `mediaId` absent.
    const { mediaId: _mediaId, ...rest } = segment;
    const clip: Clip =
      mediaId === PRIMARY_MEDIA_ID ? { ...rest, id } : { ...segment, id };
    return {
      edit: insertClips(edit, insertIndexAt(edit.clips, atMs), [clip]),
      newId: id,
    };
  }
  const toAudio = kind === "audio" || target.track === "audio";
  if (toAudio && kind === "image") {
    return { edit, newId: null };
  }
  const item: MediaItem = {
    ...segment,
    id,
    type: "media",
    mediaId,
    start: atMs,
    ...(toAudio
      ? {}
      : { transform: { ...DEFAULT_TRANSFORM, scale: DEFAULT_OVERLAY_SCALE } }),
  };
  const placed = placeItem(edit, context, item, {
    kind: toAudio ? "audio" : "overlay",
    ...(target.track === "main" ? {} : { trackId: target.trackId }),
  });
  return { edit: placed.edit, newId: id };
};

/** Adds a text at `atMs` on the lowest overlay track with room. */
export const addTextItem = (
  edit: VideoEdit,
  context: EditingContext,
  atMs: number,
  style: Partial<TextStyle> = {}
): Added => {
  const id = context.createId();
  const placed = placeItem(edit, context, {
    id,
    type: "text",
    start: Math.max(0, atMs),
    durationMs: DEFAULT_TEXT_DURATION_MS,
    text: { ...DEFAULT_TEXT_STYLE, ...style },
    transform: { ...DEFAULT_TRANSFORM },
  });
  return { edit: placed.edit, newId: id };
};

/** Adds a shape at `atMs` on the lowest overlay track with room. */
export const addShapeItem = (
  edit: VideoEdit,
  context: EditingContext,
  atMs: number,
  kind: ShapeKind
): Added => {
  const id = context.createId();
  const placed = placeItem(edit, context, {
    id,
    type: "shape",
    start: Math.max(0, atMs),
    durationMs: DEFAULT_TEXT_DURATION_MS,
    shape: defaultShapeStyle(kind),
    transform: { ...DEFAULT_TRANSFORM },
  });
  return { edit: placed.edit, newId: id };
};

/** Imports assets and, when `target` is given, puts each one on the timeline in turn. */
export const importToTimeline = (
  edit: VideoEdit,
  context: EditingContext,
  assets: readonly MediaAsset[],
  target?: InsertTarget
): { edit: VideoEdit; newIds: string[] } => {
  let next = addMediaAssets(edit, assets);
  const newIds: string[] = [];
  if (!target) {
    return { edit: next, newIds };
  }
  let atMs = target.atMs;
  for (const asset of assets) {
    const added = addMediaToTimeline(next, context, asset.id, {
      ...target,
      atMs,
    });
    if (added.newId) {
      next = added.edit;
      newIds.push(added.newId);
      const range = objectRange(next, added.newId);
      atMs = range ? range.end : atMs;
    }
  }
  return { edit: next, newIds };
};
