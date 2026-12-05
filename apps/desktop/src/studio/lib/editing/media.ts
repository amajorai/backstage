// Media of a timeline: which file a segment shows, what kind it is, how long
// it is, and the media bin edits (add, update). Pure. Removing an asset with
// its clips is `removeMedia` in `operations.ts` (it ripples the main track).

import {
  isPrimaryMediaId,
  type MediaAsset,
  type MediaKind,
  type MediaSegment,
  PRIMARY_MEDIA_ID,
  PRIMARY_MICROPHONE_MEDIA_ID,
  PRIMARY_SYSTEM_AUDIO_MEDIA_ID,
  type StudioProject,
  type Track,
  type VideoEdit,
} from "@/studio/types";

/** What the edit functions need to know about the project outside the edit. */
export interface TimelineBounds {
  /** Length of the recording (`sources.display`), 0 when there is none. */
  primaryDurationMs: number;
}

export interface EditingContext extends TimelineBounds {
  createId: () => string;
  /** Media ids of the recording's sound sources, for "Detach audio". */
  primaryAudioMediaIds: readonly string[];
}

/** Sound sources of the recording, in the order the mixer lists them. */
export const primaryAudioMediaIds = (
  project: Pick<StudioProject, "sources">
): string[] => {
  const { sources } = project;
  const ids: string[] = [];
  if (sources.microphone) {
    ids.push(PRIMARY_MICROPHONE_MEDIA_ID);
  }
  if (sources.systemAudio) {
    ids.push(PRIMARY_SYSTEM_AUDIO_MEDIA_ID);
  }
  if (sources.display?.hasAudio) {
    ids.push(PRIMARY_MEDIA_ID);
  }
  return ids;
};

export const editingContextOf = (
  project: Pick<StudioProject, "sources">,
  createId: () => string = () => crypto.randomUUID()
): EditingContext => ({
  primaryDurationMs: Math.max(0, project.sources.display?.durationMs ?? 0),
  createId,
  primaryAudioMediaIds: primaryAudioMediaIds(project),
});

export const editMedia = (edit: VideoEdit): readonly MediaAsset[] =>
  edit.media ?? [];

export const editTracks = (edit: VideoEdit): readonly Track[] =>
  edit.tracks ?? [];

/** The media a segment shows; a v2 clip without `mediaId` shows the recording. */
export const segmentMediaId = (segment: MediaSegment): string =>
  segment.mediaId ?? PRIMARY_MEDIA_ID;

export const findMediaAsset = (
  edit: VideoEdit,
  mediaId: string
): MediaAsset | undefined =>
  editMedia(edit).find((asset) => asset.id === mediaId);

/** Kind of a media id, or null when the bin does not have it (any more). */
export const mediaKindOf = (
  edit: VideoEdit,
  mediaId: string
): MediaKind | null => {
  if (mediaId === PRIMARY_MEDIA_ID) {
    return "video";
  }
  if (isPrimaryMediaId(mediaId)) {
    return "audio";
  }
  return findMediaAsset(edit, mediaId)?.kind ?? null;
};

/**
 * True for a segment that plays the recording forward: the one kind of
 * footage zooms, the drawn cursor, the camera and captions (all in
 * recording time) apply to.
 */
export const isRecordingFootage = (segment: MediaSegment): boolean =>
  segmentMediaId(segment) === PRIMARY_MEDIA_ID &&
  segment.freezeAtMs === undefined &&
  !segment.reversed;

/**
 * True for a segment that shows one frame for its whole length: an image or
 * a freeze frame. Only its length counts; it is always silent.
 */
export const isStillSegment = (
  edit: VideoEdit,
  segment: MediaSegment
): boolean =>
  segment.freezeAtMs !== undefined ||
  mediaKindOf(edit, segmentMediaId(segment)) === "image";

/** True when the segment draws a picture (video or image, not audio-only). */
export const segmentHasPicture = (
  edit: VideoEdit,
  segment: MediaSegment
): boolean => {
  const kind = mediaKindOf(edit, segmentMediaId(segment));
  return kind === "video" || kind === "image";
};

/**
 * How far a segment of this media may reach in source time. Images have no
 * end; media missing from the bin is not clamped (its clips stay as they
 * were until the file is relinked).
 */
export const mediaDurationOf = (
  edit: VideoEdit,
  bounds: TimelineBounds,
  mediaId: string
): number => {
  if (isPrimaryMediaId(mediaId)) {
    return bounds.primaryDurationMs;
  }
  const asset = findMediaAsset(edit, mediaId);
  if (!asset || asset.kind === "image") {
    return Number.POSITIVE_INFINITY;
  }
  return asset.durationMs;
};

/** Adds assets to the bin; an asset whose id is already there replaces it. */
export const addMediaAssets = (
  edit: VideoEdit,
  assets: readonly MediaAsset[]
): VideoEdit => {
  if (assets.length === 0) {
    return edit;
  }
  const incoming = new Set(assets.map((asset) => asset.id));
  return {
    ...edit,
    media: [
      ...editMedia(edit).filter((asset) => !incoming.has(asset.id)),
      ...assets,
    ],
  };
};

/** Changes one asset (a relinked file, the reversed copy). */
export const updateMediaAsset = (
  edit: VideoEdit,
  mediaId: string,
  patch: Partial<Omit<MediaAsset, "id">>
): VideoEdit => {
  if (!findMediaAsset(edit, mediaId)) {
    return edit;
  }
  return {
    ...edit,
    media: editMedia(edit).map((asset) =>
      asset.id === mediaId ? { ...asset, ...patch } : asset
    ),
  };
};

/** How many clips and items show this media. */
export const mediaUseCount = (edit: VideoEdit, mediaId: string): number => {
  let count = edit.clips.filter(
    (clip) => segmentMediaId(clip) === mediaId
  ).length;
  for (const track of editTracks(edit)) {
    for (const item of track.items) {
      if (item.type === "media" && item.mediaId === mediaId) {
        count += 1;
      }
    }
  }
  return count;
};

/** A media id resolved to its file, for the renderer, the mixer and the bin. */
export interface ResolvedMedia {
  id: string;
  kind: MediaKind;
  name: string;
  /** File relative to the project folder (or absolute). */
  path: string;
  durationMs: number;
  /** 0 for audio. */
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  /** Source time of the file's first frame (recording tracks); 0 for bin media. */
  offsetMs: number;
  /** True for the recording's own tracks: cursor, zooms and camera follow them. */
  isPrimary: boolean;
  reversedPath?: string;
}

type ProjectMediaInfo = Pick<StudioProject, "sources" | "kind">;

const resolvePrimary = (
  project: ProjectMediaInfo,
  mediaId: string
): ResolvedMedia | null => {
  const { display, microphone, systemAudio } = project.sources;
  if (mediaId === PRIMARY_MEDIA_ID) {
    if (!display) {
      return null;
    }
    return {
      id: mediaId,
      kind: "video",
      name: project.kind === "recording" ? "Screen recording" : "Video",
      path: display.path,
      durationMs: display.durationMs,
      width: display.width,
      height: display.height,
      fps: display.fps,
      hasAudio: display.hasAudio === true,
      offsetMs: display.offsetMs,
      isPrimary: true,
    };
  }
  let audio = systemAudio;
  if (mediaId === PRIMARY_MICROPHONE_MEDIA_ID) {
    audio = microphone;
  } else if (mediaId !== PRIMARY_SYSTEM_AUDIO_MEDIA_ID) {
    return null;
  }
  if (!audio) {
    return null;
  }
  return {
    id: mediaId,
    kind: "audio",
    name:
      mediaId === PRIMARY_MICROPHONE_MEDIA_ID ? "Microphone" : "System audio",
    path: audio.path,
    durationMs: audio.durationMs,
    width: 0,
    height: 0,
    fps: 0,
    hasAudio: true,
    offsetMs: audio.offsetMs,
    isPrimary: true,
  };
};

/** The file behind a media id, or null when it is not in the project. */
export const resolveMedia = (
  project: ProjectMediaInfo,
  edit: VideoEdit,
  mediaId: string
): ResolvedMedia | null => {
  if (isPrimaryMediaId(mediaId)) {
    return resolvePrimary(project, mediaId);
  }
  const asset = findMediaAsset(edit, mediaId);
  if (!asset) {
    return null;
  }
  return {
    id: asset.id,
    kind: asset.kind,
    name: asset.name,
    path: asset.path,
    durationMs: asset.durationMs,
    width: asset.width ?? 0,
    height: asset.height ?? 0,
    fps: asset.fps ?? 0,
    hasAudio: asset.kind === "audio" || asset.hasAudio === true,
    offsetMs: 0,
    isPrimary: false,
    ...(asset.reversedPath ? { reversedPath: asset.reversedPath } : {}),
  };
};

/** Everything the media bin lists: the recording's tracks first, then imports. */
export const binMedia = (
  project: ProjectMediaInfo,
  edit: VideoEdit
): ResolvedMedia[] => {
  const ids = [
    PRIMARY_MEDIA_ID,
    PRIMARY_MICROPHONE_MEDIA_ID,
    PRIMARY_SYSTEM_AUDIO_MEDIA_ID,
    ...editMedia(edit).map((asset) => asset.id),
  ];
  return ids
    .map((id) => resolveMedia(project, edit, id))
    .filter((media): media is ResolvedMedia => media !== null);
};
