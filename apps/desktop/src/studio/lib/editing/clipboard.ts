// Copy, paste and duplicate of timeline objects. Pure. The clipboard holds
// copies of the objects, not references, so editing the originals after a
// copy does not change what is pasted. It belongs to one project: clips and
// items point at that project's media.

import {
  insertClips,
  insertIndexAt,
  mainClipStarts,
} from "@/studio/lib/editing/main-track";
import {
  type EditingContext,
  mediaKindOf,
  segmentMediaId,
} from "@/studio/lib/editing/media";
import { findItem, itemEnd, placeItem } from "@/studio/lib/editing/tracks";
import type { Clip, TrackItem, TrackKind, VideoEdit } from "@/studio/types";

export interface ClipboardItem {
  item: TrackItem;
  trackKind: TrackKind;
  /** Items copied from the same track share a group and are pasted onto one track. */
  group: string;
}

export interface TimelineClipboard {
  /** Project the objects were copied from; pasting elsewhere is refused. */
  projectId: string;
  /** Main-track clips, in timeline order. */
  clips: Clip[];
  items: ClipboardItem[];
  /** Earliest start among the copied objects; a paste puts it at the playhead. */
  anchorMs: number;
}

/** Copies clips and items; null when none of the ids exist. */
export const copyObjects = (
  edit: VideoEdit,
  projectId: string,
  ids: readonly string[]
): TimelineClipboard | null => {
  const wanted = new Set(ids);
  const starts = mainClipStarts(edit.clips);
  const clips: Clip[] = [];
  let anchorMs = Number.POSITIVE_INFINITY;
  for (const [index, clip] of edit.clips.entries()) {
    if (wanted.has(clip.id)) {
      clips.push(structuredClone(clip));
      anchorMs = Math.min(anchorMs, starts[index]);
    }
  }
  const items: ClipboardItem[] = [];
  for (const id of ids) {
    const location = findItem(edit, id);
    if (location) {
      items.push({
        item: structuredClone(location.item),
        trackKind: location.track.kind,
        group: location.track.id,
      });
      anchorMs = Math.min(anchorMs, location.item.start);
    }
  }
  if (clips.length === 0 && items.length === 0) {
    return null;
  }
  items.sort((a, b) => a.item.start - b.item.start);
  return { projectId, clips, items, anchorMs };
};

/** True when the object's media is still in this edit (a removed asset cannot be pasted). */
const hasMedia = (edit: VideoEdit, mediaId: string): boolean =>
  mediaKindOf(edit, mediaId) !== null;

/**
 * Pastes at `atMs`: clips go in at the main-track boundary nearest to it, in
 * their order; items keep their distance from the earliest copied object.
 * Returns the ids of the pasted objects.
 */
export const pasteObjects = (
  edit: VideoEdit,
  context: EditingContext,
  clipboard: TimelineClipboard,
  atMs: number
): { edit: VideoEdit; newIds: string[] } => {
  const newIds: string[] = [];
  const clips = clipboard.clips
    .filter((clip) => hasMedia(edit, segmentMediaId(clip)))
    .map((clip) => ({ ...structuredClone(clip), id: context.createId() }));
  let next =
    clips.length > 0
      ? insertClips(edit, insertIndexAt(edit.clips, atMs), clips)
      : edit;
  newIds.push(...clips.map((clip) => clip.id));
  const trackOfGroup = new Map<string, string>();
  for (const entry of clipboard.items) {
    const { item } = entry;
    if (item.type === "media" && !hasMedia(next, item.mediaId)) {
      continue;
    }
    const pasted: TrackItem = {
      ...structuredClone(item),
      id: context.createId(),
      start: Math.max(0, atMs + item.start - clipboard.anchorMs),
    };
    const placed = placeItem(next, context, pasted, {
      kind: entry.trackKind,
      trackId: trackOfGroup.get(entry.group),
    });
    next = placed.edit;
    trackOfGroup.set(entry.group, placed.trackId);
    newIds.push(pasted.id);
  }
  return { edit: next, newIds };
};

/**
 * Duplicates objects: a clip's copy goes right after it on the main track;
 * an item's copy right after it on its own track, or on a new track when
 * that spot is taken. Returns the ids of the copies.
 */
export const duplicateObjects = (
  edit: VideoEdit,
  context: EditingContext,
  ids: readonly string[]
): { edit: VideoEdit; newIds: string[] } => {
  const wanted = new Set(ids);
  const newIds: string[] = [];
  let next = edit;
  // Last clip first, so inserting a copy does not move the clips still to do.
  for (let index = edit.clips.length - 1; index >= 0; index--) {
    const clip = edit.clips[index];
    if (!wanted.has(clip.id)) {
      continue;
    }
    const { transitionIn: _transition, ...rest } = clip;
    const copy: Clip = { ...structuredClone(rest), id: context.createId() };
    next = insertClips(next, index + 1, [copy]);
    newIds.unshift(copy.id);
  }
  for (const id of ids) {
    const location = findItem(next, id);
    if (!location) {
      continue;
    }
    const copy: TrackItem = {
      ...structuredClone(location.item),
      id: context.createId(),
      start: itemEnd(location.item),
    };
    next = placeItem(next, context, copy, {
      trackId: location.track.id,
      kind: location.track.kind,
    }).edit;
    newIds.push(copy.id);
  }
  return { edit: next, newIds };
};
