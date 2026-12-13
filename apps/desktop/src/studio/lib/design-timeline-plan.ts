// The pure rules of switching a project between image mode (the design
// editor) and timeline mode (the video editor). The file and editor work is
// in `design-timeline.ts`.
//
// A design opens on the timeline as a video project whose screen track shows
// its pages one after the other. The two are linked both ways: the design
// folder keeps `timeline.json` (this file's `TimelineLink`), the video
// project keeps the design id in `project.json` (`designId`).

import { MIN_CLIP_SOURCE_MS } from "@/studio/lib/timeline";
import {
  type Clip,
  DEFAULT_IMAGE_DURATION_MS,
  PRIMARY_MEDIA_ID,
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
}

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

/** File name of a page picture in the work folder: page-001.jpg and so on. */
export const pageFileName = (index: number): string =>
  `page-${String(index + 1).padStart(3, "0")}.jpg`;

/** File name a remade screen track gets inside the project folder. */
export const designTrackFileName = (now: number): string => `design-${now}.mp4`;
