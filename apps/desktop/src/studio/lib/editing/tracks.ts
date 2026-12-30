// Overlay and audio tracks: finding, placing, moving, trimming, splitting
// and deleting items, track flags and order, and the ripple shift that keeps
// other tracks in step with main-track edits. Pure.
//
// Tracks are made and removed by the edits themselves (as in CapCut): an
// item that finds no free room gets a new track, and a track whose last item
// leaves is removed.

import {
  type EditingContext,
  editTracks,
  isStillSegment,
  mediaDurationOf,
  mediaKindOf,
} from "@/studio/lib/editing/media";
import {
  type SegmentEdge,
  segmentDuration,
  splitSegment,
  trimSegment,
} from "@/studio/lib/editing/segments";
import {
  MIN_ITEM_MS,
  type Track,
  type TrackFlags,
  type TrackItem,
  type TrackKind,
  type VideoEdit,
} from "@/studio/types";

export const itemDuration = (item: TrackItem): number =>
  item.type === "media" ? segmentDuration(item) : item.durationMs;

export const itemEnd = (item: TrackItem): number =>
  item.start + itemDuration(item);

export interface ItemLocation {
  track: Track;
  trackIndex: number;
  item: TrackItem;
  itemIndex: number;
}

export const findItem = (
  edit: VideoEdit,
  itemId: string
): ItemLocation | null => {
  const tracks = editTracks(edit);
  for (const [trackIndex, track] of tracks.entries()) {
    const itemIndex = track.items.findIndex((item) => item.id === itemId);
    if (itemIndex >= 0) {
      return { track, trackIndex, item: track.items[itemIndex], itemIndex };
    }
  }
  return null;
};

/** Audio-only media goes on audio tracks; every picture on overlay tracks. */
export const trackKindForItem = (
  edit: VideoEdit,
  item: TrackItem
): TrackKind =>
  item.type === "media" && mediaKindOf(edit, item.mediaId) === "audio"
    ? "audio"
    : "overlay";

const byStart = (a: TrackItem, b: TrackItem): number => {
  if (a.start !== b.start) {
    return a.start - b.start;
  }
  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? -1 : 1;
};

/** Sorts a track's items and pushes any item that overlaps the one before it to the right. */
export const settleItems = (items: readonly TrackItem[]): TrackItem[] => {
  const result: TrackItem[] = [];
  let previousEnd = 0;
  for (const item of [...items].sort(byStart)) {
    const start = Math.max(item.start, previousEnd, 0);
    const placed = start === item.start ? item : { ...item, start };
    result.push(placed);
    previousEnd = itemEnd(placed);
  }
  return result;
};

export const isRangeFree = (
  track: Track,
  start: number,
  end: number,
  ignoreId?: string
): boolean =>
  track.items.every(
    (item) =>
      item.id === ignoreId || itemEnd(item) <= start || item.start >= end
  );

/** True when the item could start at `startMs` on the track it is on. */
export const hasRoomAt = (
  edit: VideoEdit,
  itemId: string,
  startMs: number
): boolean => {
  const location = findItem(edit, itemId);
  return (
    location !== null &&
    isRangeFree(
      location.track,
      startMs,
      startMs + itemDuration(location.item),
      itemId
    )
  );
};

/** Writes the tracks back, dropping tracks that have no items left. */
const withTracks = (edit: VideoEdit, tracks: readonly Track[]): VideoEdit => ({
  ...edit,
  tracks: tracks.filter((track) => track.items.length > 0),
});

export interface PlaceOptions {
  /** Track to try first; a new track is added next to it when it is busy. */
  trackId?: string;
  /**
   * Kind of track to use. Defaults to `trackKindForItem`; detached sound of
   * a video is a video-media item that belongs on an audio track.
   */
  kind?: TrackKind;
}

export interface Placed {
  edit: VideoEdit;
  /** Track the item went on. */
  trackId: string;
}

/**
 * Puts an item on the timeline at its `start`: on the preferred track when
 * it has room there, else on the first track of the right kind with room,
 * else on a new track (next to the preferred one, or on top).
 */
export const placeItem = (
  edit: VideoEdit,
  context: EditingContext,
  item: TrackItem,
  options: PlaceOptions = {}
): Placed => {
  const tracks = [...editTracks(edit)];
  const kind = options.kind ?? trackKindForItem(edit, item);
  const placedItem = item.start < 0 ? { ...item, start: 0 } : item;
  const start = placedItem.start;
  const end = itemEnd(placedItem);
  const fits = (track: Track): boolean =>
    track.kind === kind && !track.locked && isRangeFree(track, start, end);
  const preferredIndex = tracks.findIndex(
    (track) => track.id === options.trackId
  );
  let index =
    preferredIndex >= 0 && fits(tracks[preferredIndex]) ? preferredIndex : -1;
  if (index < 0) {
    index = tracks.findIndex(fits);
  }
  if (index >= 0) {
    const track = tracks[index];
    tracks[index] = {
      ...track,
      items: settleItems([...track.items, placedItem]),
    };
    return { edit: withTracks(edit, tracks), trackId: track.id };
  }
  const track: Track = { id: context.createId(), kind, items: [placedItem] };
  const at = preferredIndex >= 0 ? preferredIndex + 1 : tracks.length;
  tracks.splice(at, 0, track);
  return { edit: withTracks(edit, tracks), trackId: track.id };
};

/** Replaces one item (found by id) using `recipe`; the track is re-settled. */
export const updateItem = (
  edit: VideoEdit,
  itemId: string,
  recipe: (item: TrackItem) => TrackItem
): VideoEdit => {
  const location = findItem(edit, itemId);
  if (!location || location.track.locked) {
    return edit;
  }
  const tracks = [...editTracks(edit)];
  const items = [...location.track.items];
  items[location.itemIndex] = recipe(location.item);
  tracks[location.trackIndex] = {
    ...location.track,
    items: settleItems(items),
  };
  return withTracks(edit, tracks);
};

/**
 * Moves an item to `start` on `trackId` (its own track when absent). When
 * the room there is taken the item goes on a new track next to it, as
 * dropping onto a busy spot does in CapCut. Locked tracks are left alone.
 */
export const moveItem = (
  edit: VideoEdit,
  context: EditingContext,
  itemId: string,
  start: number,
  trackId?: string
): Placed | null => {
  const location = findItem(edit, itemId);
  if (!(location && Number.isFinite(start)) || location.track.locked) {
    return null;
  }
  const tracks = [...editTracks(edit)];
  tracks[location.trackIndex] = {
    ...location.track,
    items: location.track.items.filter((item) => item.id !== itemId),
  };
  // The emptied track stays until the item is placed, so "next to it" works;
  // `placeItem` drops it afterwards when the item went elsewhere.
  return placeItem(
    { ...edit, tracks },
    context,
    { ...location.item, start: Math.max(0, start) },
    { trackId: trackId ?? location.track.id, kind: location.track.kind }
  );
};

/** Room an item has around it on its track: previous end and next start. */
const neighbourLimits = (
  location: ItemLocation
): { before: number; after: number } => {
  let before = 0;
  let after = Number.POSITIVE_INFINITY;
  for (const other of location.track.items) {
    if (other.id === location.item.id) {
      continue;
    }
    if (itemEnd(other) <= location.item.start) {
      before = Math.max(before, itemEnd(other));
    } else if (other.start >= itemEnd(location.item)) {
      after = Math.min(after, other.start);
    }
  }
  return { before, after };
};

/**
 * Moves the start or end edge of an item by `deltaMs` of output time. The
 * edge stops at its neighbours, at 0 and at the ends of its media; the item
 * keeps at least `MIN_ITEM_MS`.
 */
export const trimItem = (
  edit: VideoEdit,
  context: EditingContext,
  itemId: string,
  edge: SegmentEdge,
  deltaMs: number
): VideoEdit => {
  const location = findItem(edit, itemId);
  if (!location || location.track.locked || !Number.isFinite(deltaMs)) {
    return edit;
  }
  const { item } = location;
  const { before, after } = neighbourLimits(location);
  const delta =
    edge === "start"
      ? Math.max(deltaMs, before - item.start)
      : Math.min(deltaMs, after - itemEnd(item));
  const oldDuration = itemDuration(item);
  return updateItem(edit, itemId, (current) => {
    let next: TrackItem;
    if (current.type === "media") {
      next = trimSegment(
        current,
        edge,
        delta,
        mediaDurationOf(edit, context, current.mediaId),
        isStillSegment(edit, current)
      );
    } else {
      const length =
        edge === "start"
          ? current.durationMs - delta
          : current.durationMs + delta;
      next = { ...current, durationMs: Math.max(MIN_ITEM_MS, length) };
    }
    if (edge === "start") {
      // The right edge stays put: the start moves by what the item lost.
      next = {
        ...next,
        start: current.start + oldDuration - itemDuration(next),
      };
    }
    return next;
  });
};

/**
 * Splits an item at output time `atMs`. Returns the edit unchanged when the
 * time is not inside the item or a part would be shorter than `MIN_ITEM_MS`.
 */
export const splitItem = (
  edit: VideoEdit,
  context: EditingContext,
  itemId: string,
  atMs: number
): { edit: VideoEdit; newId: string | null } => {
  const location = findItem(edit, itemId);
  if (!location || location.track.locked) {
    return { edit, newId: null };
  }
  const { item } = location;
  const localMs = atMs - item.start;
  const duration = itemDuration(item);
  if (localMs < MIN_ITEM_MS || duration - localMs < MIN_ITEM_MS) {
    return { edit, newId: null };
  }
  const newId = context.createId();
  let parts: [TrackItem, TrackItem] | null;
  if (item.type === "media") {
    parts = splitSegment(item, localMs, isStillSegment(edit, item));
  } else {
    parts = [
      { ...item, durationMs: localMs },
      { ...item, durationMs: duration - localMs },
    ];
  }
  if (!parts) {
    return { edit, newId: null };
  }
  const { animationOut: _out, ...firstRest } = parts[0];
  const { animationIn: _in, ...secondRest } = parts[1];
  const first = firstRest as TrackItem;
  const second = { ...secondRest, id: newId, start: atMs } as TrackItem;
  const tracks = [...editTracks(edit)];
  const items = location.track.items.filter((other) => other.id !== itemId);
  tracks[location.trackIndex] = {
    ...location.track,
    items: settleItems([...items, first, second]),
  };
  return { edit: withTracks(edit, tracks), newId };
};

/**
 * Removes items. With `ripple`, later items on the same track move left by
 * the removed length, closing the gap.
 */
export const deleteItems = (
  edit: VideoEdit,
  itemIds: readonly string[],
  ripple = false
): VideoEdit => {
  const doomed = new Set(itemIds);
  const tracks = editTracks(edit).map((track) => {
    if (track.locked || !track.items.some((item) => doomed.has(item.id))) {
      return track;
    }
    const removed = track.items.filter((item) => doomed.has(item.id));
    let items = track.items.filter((item) => !doomed.has(item.id));
    if (ripple) {
      // Last gap first, so earlier shifts do not move the later gaps.
      for (const gone of [...removed].sort(byStart).reverse()) {
        const length = itemDuration(gone);
        items = items.map((item) =>
          item.start >= itemEnd(gone)
            ? { ...item, start: item.start - length }
            : item
        );
      }
    }
    return { ...track, items: settleItems(items) };
  });
  return withTracks(edit, tracks);
};

/**
 * Ripple: every item on an unlocked track that starts at or after `fromMs`
 * moves by `deltaMs`. Used when a main-track edit changes the length of
 * everything after `fromMs`.
 */
export const shiftItems = (
  edit: VideoEdit,
  fromMs: number,
  deltaMs: number
): VideoEdit => {
  if (deltaMs === 0 || !Number.isFinite(deltaMs)) {
    return edit;
  }
  const tracks = editTracks(edit).map((track) => {
    if (track.locked || !track.items.some((item) => item.start >= fromMs)) {
      return track;
    }
    return {
      ...track,
      items: settleItems(
        track.items.map((item) =>
          item.start >= fromMs
            ? { ...item, start: Math.max(0, item.start + deltaMs) }
            : item
        )
      ),
    };
  });
  return withTracks(edit, tracks);
};

/** Mute, lock or hide a track, or the main track with `"main"`. */
export const setTrackFlags = (
  edit: VideoEdit,
  trackId: string,
  flags: TrackFlags & { name?: string }
): VideoEdit => {
  if (trackId === "main") {
    const { name: _name, ...mainFlags } = flags;
    return { ...edit, mainTrack: { ...edit.mainTrack, ...mainFlags } };
  }
  const tracks = editTracks(edit);
  if (!tracks.some((track) => track.id === trackId)) {
    return edit;
  }
  return {
    ...edit,
    tracks: tracks.map((track) =>
      track.id === trackId ? { ...track, ...flags } : track
    ),
  };
};

/** Moves a track to `toIndex` in the stacking order. */
export const moveTrack = (
  edit: VideoEdit,
  trackId: string,
  toIndex: number
): VideoEdit => {
  const tracks = [...editTracks(edit)];
  const from = tracks.findIndex((track) => track.id === trackId);
  if (from < 0) {
    return edit;
  }
  const [track] = tracks.splice(from, 1);
  const at = Math.max(0, Math.min(tracks.length, Math.round(toIndex)));
  tracks.splice(at, 0, track);
  return { ...edit, tracks };
};
