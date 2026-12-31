// The pure rules of switching a project between image mode (the design
// editor) and timeline mode (the video editor). The file and editor work is
// in `design-timeline.ts`.
//
// A design opens on the timeline as a video project whose screen track shows
// its pages one after the other. The two are linked both ways: the design
// folder keeps `timeline.json` (this file's `TimelineLink`), the video
// project keeps the design id in `project.json` (`designId`).

import {
  fitTransitions,
  mainTrackDuration,
} from "@/studio/lib/editing/main-track";
import { isRecordingFootage } from "@/studio/lib/editing/media";
import { segmentDuration } from "@/studio/lib/editing/segments";
import { itemEnd, settleItems } from "@/studio/lib/editing/tracks";
import { MIN_CLIP_SOURCE_MS } from "@/studio/lib/timeline";
import {
  type Clip,
  DEFAULT_IMAGE_DURATION_MS,
  MIN_ITEM_MS,
  PRIMARY_MEDIA_ID,
  type TrackItem,
  type VideoEdit,
} from "@/studio/types";

export const TIMELINE_LINK_SCHEMA_VERSION = 1;

/**
 * Which side the pair started from.
 * - "design": the video was made from the design. A design change makes its
 *   pages again on the timeline; the timeline edits stay.
 * - "video": the design is a still taken from a recording or an imported
 *   video. Switching back opens the video as it is.
 */
export type TimelineOrigin = "design" | "video";

/** `<appData>/thumbnails/<designId>/timeline.json`. */
export interface TimelineLink {
  schemaVersion: number;
  /** The linked video project. */
  projectId: string;
  projectDir: string;
  origin: TimelineOrigin;
  /** Fingerprint of the pages last put on the timeline ("design" origin). */
  designKey?: string;
  /** Ids of those pages, in order. Absent in links of older versions. */
  pageIds?: string[];
}

const isPageIds = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((id) => typeof id === "string");

/** Reads a parsed `timeline.json`, or null when it is not a usable link. */
export const parseTimelineLink = (raw: unknown): TimelineLink | null => {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const data = raw as Record<string, unknown>;
  const version =
    typeof data.schemaVersion === "number" ? data.schemaVersion : 0;
  if (version > TIMELINE_LINK_SCHEMA_VERSION) {
    // Written by a newer app: not ours to read or overwrite.
    return null;
  }
  if (
    typeof data.projectId !== "string" ||
    !data.projectId ||
    typeof data.projectDir !== "string" ||
    !data.projectDir
  ) {
    return null;
  }
  return {
    schemaVersion: TIMELINE_LINK_SCHEMA_VERSION,
    projectId: data.projectId,
    projectDir: data.projectDir,
    origin: data.origin === "video" ? "video" : "design",
    ...(typeof data.designKey === "string"
      ? { designKey: data.designKey }
      : {}),
    ...(isPageIds(data.pageIds) ? { pageIds: data.pageIds } : {}),
  };
};

/** Longest side of the video made from a design. */
export const MAX_TIMELINE_SIDE = 3840;
const MIN_TIMELINE_SIDE = 16;

const evenAtLeast = (value: number): number =>
  Math.max(MIN_TIMELINE_SIDE, Math.round(value / 2) * 2);

/**
 * Pixel size of the video for a design: the design's own size, brought down
 * to at most 3840 on the long side, in even numbers (4:2:0 video needs them).
 */
export const timelineSize = (
  width: number,
  height: number
): { width: number; height: number } => {
  const w = width > 0 ? width : 1920;
  const h = height > 0 ? height : 1080;
  const scale = Math.min(1, MAX_TIMELINE_SIDE / Math.max(w, h));
  return { width: evenAtLeast(w * scale), height: evenAtLeast(h * scale) };
};

/** How long each page stays on screen when a design opens on the timeline. */
export const PAGE_DURATION_MS = DEFAULT_IMAGE_DURATION_MS;

/** True for a clip that shows the screen track (the pages). */
const showsPages = (clip: Clip): boolean =>
  clip.mediaId === undefined || clip.mediaId === PRIMARY_MEDIA_ID;

const isWholeClip = (clips: readonly Clip[], durationMs: number): boolean =>
  clips.length === 1 &&
  showsPages(clips[0]) &&
  clips[0].freezeAtMs === undefined &&
  clips[0].sourceStart <= 1 &&
  Math.abs(clips[0].sourceEnd - durationMs) <= 1 &&
  clips[0].speed === 1;

/** A clip of the pages fitted to a screen track of `durationMs`, or null. */
const fitToPages = (clip: Clip, durationMs: number): Clip | null => {
  if (!showsPages(clip)) {
    // Another file from the media bin: the new pages do not change it.
    return clip;
  }
  if (clip.freezeAtMs !== undefined) {
    // A freeze frame keeps its length and holds a frame that still exists.
    return {
      ...clip,
      freezeAtMs: Math.min(clip.freezeAtMs, Math.max(0, durationMs - 1)),
    };
  }
  const sourceEnd = Math.min(clip.sourceEnd, durationMs);
  return sourceEnd - clip.sourceStart >= MIN_CLIP_SOURCE_MS
    ? { ...clip, sourceEnd }
    : null;
};

/**
 * The clips after the pages were made again and the screen track went from
 * `oldDurationMs` to `newDurationMs`:
 * - one untouched clip over the whole old track covers the whole new one;
 * - otherwise the cuts stay, clipped to the new length, and pages added at
 *   the end come in as one more clip. Clips of other media stay as they are.
 */
export const clipsForNewPages = (
  clips: readonly Clip[],
  oldDurationMs: number,
  newDurationMs: number,
  createId: () => string = () => crypto.randomUUID()
): Clip[] => {
  const whole = (id: string): Clip => ({
    id,
    sourceStart: 0,
    sourceEnd: newDurationMs,
    speed: 1,
  });
  if (clips.length === 0) {
    return [whole(createId())];
  }
  if (isWholeClip(clips, oldDurationMs)) {
    return [{ ...clips[0], ...whole(clips[0].id) }];
  }
  const kept = clips
    .map((clip) => fitToPages(clip, newDurationMs))
    .filter((clip): clip is Clip => clip !== null);
  if (newDurationMs - oldDurationMs >= MIN_CLIP_SOURCE_MS) {
    kept.push({
      id: createId(),
      sourceStart: oldDurationMs,
      sourceEnd: newDurationMs,
      speed: 1,
    });
  }
  return kept.length > 0 ? kept : [whole(createId())];
};

/** The screen track before and after its pages were made again. */
export interface PagesChange {
  oldDurationMs: number;
  newDurationMs: number;
  /** Without the ids of both sides a page is known by its place. */
  oldPageIds?: readonly string[];
  newPageIds?: readonly string[];
}

/** A part of the video that shows one page, or a clip of something else. */
interface Stretch {
  clipId: string;
  /** Page index, or null for other media, freeze frames and reversed clips. */
  page: number | null;
  sourceStart: number;
  speed: number;
  /** Output time. */
  start: number;
  end: number;
}

const pageCountOf = (
  durationMs: number,
  pageIds: readonly string[] | undefined
): number =>
  pageIds?.length || Math.max(1, Math.round(durationMs / PAGE_DURATION_MS));

const stretchesOf = (clips: readonly Clip[], pageCount: number): Stretch[] => {
  const stretches: Stretch[] = [];
  let clipStart = 0;
  for (const clip of clips) {
    const { id: clipId, sourceStart, sourceEnd, speed } = clip;
    const clipEnd = clipStart + segmentDuration(clip);
    if (!isRecordingFootage(clip)) {
      stretches.push({
        clipId,
        page: null,
        sourceStart,
        speed,
        start: clipStart,
        end: clipEnd,
      });
      clipStart = clipEnd;
      continue;
    }
    let from = sourceStart;
    while (from < sourceEnd) {
      // The track can be a little longer than its pages: that is the last one.
      const page = Math.min(Math.floor(from / PAGE_DURATION_MS), pageCount - 1);
      const to =
        page < pageCount - 1
          ? Math.min(sourceEnd, (page + 1) * PAGE_DURATION_MS)
          : sourceEnd;
      stretches.push({
        clipId,
        page,
        sourceStart: from,
        speed,
        start: clipStart + (from - sourceStart) / speed,
        end: clipStart + (to - sourceStart) / speed,
      });
      from = to;
    }
    clipStart = clipEnd;
  }
  return stretches;
};

/**
 * Where a moment of an old stretch plays now, or null when its page (or its
 * clip) is not in the video any more.
 */
const placeIn = (
  after: readonly Stretch[],
  old: Stretch,
  outputMs: number,
  newPage: number | null
): number | null => {
  if (old.page === null) {
    const same = after.find((stretch) => stretch.clipId === old.clipId);
    return same ? Math.min(same.start + outputMs - old.start, same.end) : null;
  }
  const shown = after.filter(
    (stretch) => stretch.page !== null && stretch.page === newPage
  );
  if (newPage === null || shown.length === 0) {
    return null;
  }
  const sourceMs =
    old.sourceStart +
    (outputMs - old.start) * old.speed +
    (newPage - old.page) * PAGE_DURATION_MS;
  const timeIn = (stretch: Stretch): number =>
    stretch.start + (sourceMs - stretch.sourceStart) / stretch.speed;
  const covering = shown.filter(
    (stretch) =>
      sourceMs >= stretch.sourceStart && timeIn(stretch) < stretch.end
  );
  const here =
    covering.find((stretch) => stretch.clipId === old.clipId) ?? covering[0];
  if (here) {
    return timeIn(here);
  }
  // This moment of the page was cut out: what the page shows next.
  const next = shown.find((stretch) => stretch.sourceStart > sourceMs);
  return (next ?? shown[0]).start;
};

/** `item` at `start` and without `lostMs` of its time, or null when too little is left. */
const movedItem = (
  item: TrackItem,
  start: number,
  lostMs: number
): TrackItem | null => {
  const moved = { ...item, start: Math.max(0, Math.round(start)) };
  // Music and other media play on over the page that comes next.
  if (moved.type === "media" || lostMs <= 0) {
    return moved;
  }
  const durationMs = Math.round(moved.durationMs - lostMs);
  return durationMs >= MIN_ITEM_MS ? { ...moved, durationMs } : null;
};

/**
 * The edit after the pages were made again. The clips follow
 * `clipsForNewPages`, with transitions that fit them. Titles and other items
 * on unlocked tracks move with the page they start on:
 * - an item on removed pages only goes away, and a title that is also on
 *   other pages loses the time it had on the removed ones;
 * - an item that runs on over a whole further page (music, a watermark)
 *   starts with the first of its pages;
 * - an item after the end (an end card) keeps its distance to the end.
 */
export const editForNewPages = (
  edit: VideoEdit,
  change: PagesChange,
  createId?: () => string
): VideoEdit => {
  const { oldDurationMs, newDurationMs, oldPageIds, newPageIds } = change;
  const clips = fitTransitions(
    clipsForNewPages(edit.clips, oldDurationMs, newDurationMs, createId)
  );
  if (!edit.tracks) {
    return { ...edit, clips };
  }
  const newCount = pageCountOf(newDurationMs, newPageIds);
  const before = stretchesOf(
    edit.clips,
    pageCountOf(oldDurationMs, oldPageIds)
  );
  const after = stretchesOf(clips, newCount);
  const oldEnd = mainTrackDuration(edit.clips);
  const newEnd = mainTrackDuration(clips);

  const newPageOf = (page: number | null): number | null => {
    if (page === null) {
      return null;
    }
    const index =
      oldPageIds && newPageIds ? newPageIds.indexOf(oldPageIds[page]) : page;
    return index >= 0 && index < newCount ? index : null;
  };

  const place = (item: TrackItem): TrackItem | null => {
    if (item.start >= oldEnd) {
      return movedItem(item, newEnd + item.start - oldEnd, 0);
    }
    const end = itemEnd(item);
    const under = before.filter(
      (stretch) => stretch.end > item.start && stretch.start < end
    );
    const places: number[] = [];
    let lostMs = 0;
    for (const stretch of under) {
      const from = Math.max(item.start, stretch.start);
      const time = placeIn(after, stretch, from, newPageOf(stretch.page));
      if (time === null) {
        lostMs += Math.min(end, stretch.end) - from;
      } else {
        places.push(time);
      }
    }
    if (places.length === 0) {
      return null;
    }
    const runsOn = under.slice(1).some((stretch) => stretch.end <= end);
    return movedItem(item, runsOn ? Math.min(...places) : places[0], lostMs);
  };

  const tracks = edit.tracks
    .map((track) =>
      track.locked
        ? track
        : {
            ...track,
            items: settleItems(
              track.items.map(place).filter((item) => item !== null)
            ),
          }
    )
    .filter((track) => track.locked || track.items.length > 0);
  return { ...edit, clips, tracks };
};

/** File name of a page picture in the work folder: page-001.jpg and so on. */
export const pageFileName = (index: number): string =>
  `page-${String(index + 1).padStart(3, "0")}.jpg`;

/** File name a remade screen track gets inside the project folder. */
export const designTrackFileName = (now: number): string => `design-${now}.mp4`;
