// What the timeline plays: one sound segment per clip or item and sound
// source, on the output timeline, with its gain and fades. The export turns
// these into the Rust audio edit list; the player drives its audio graph
// from them. Pure.
//
// A main-track clip of the recording plays every sound of the recording
// (microphone, system audio, the display file's own sound), each with its
// level from `edit.audio`, as v2 did. Transitions crossfade: both clips play
// on over the transition window with a fade as long as the window.

import { mainClipStarts } from "@/studio/lib/editing/main-track";
import {
  type EditingContext,
  editTracks,
  findMediaAsset,
  isStillSegment,
  mediaDurationOf,
  segmentMediaId,
} from "@/studio/lib/editing/media";
import { segmentDuration } from "@/studio/lib/editing/segments";
import {
  isPrimaryMediaId,
  type MediaSegment,
  PRIMARY_MEDIA_ID,
  PRIMARY_MICROPHONE_MEDIA_ID,
  type VideoEdit,
} from "@/studio/types";

export interface SoundSegment {
  /** The clip or item the sound belongs to. */
  ownerId: string;
  /** Media whose sound plays: a `PRIMARY_*` id or an asset id. */
  mediaId: string;
  /** Where the sound starts in the edited video. */
  outputStartMs: number;
  /** Source range (recording time for `PRIMARY_*` ids, file time otherwise). */
  sourceStartMs: number;
  sourceEndMs: number;
  speed: number;
  /** Linear gain: the segment's volume times the recording's level for its tracks. */
  gain: number;
  fadeInMs: number;
  fadeOutMs: number;
}

export type SoundContext = Pick<
  EditingContext,
  "primaryDurationMs" | "primaryAudioMediaIds"
>;

/** Media ids a segment sounds through. A video on an audio track plays its own sound only. */
const soundIdsOf = (
  edit: VideoEdit,
  context: SoundContext,
  segment: MediaSegment,
  onAudioTrack: boolean
): string[] => {
  const silent =
    segment.muted ||
    segment.audioDetached ||
    segment.reversed ||
    isStillSegment(edit, segment);
  if (silent) {
    return [];
  }
  const mediaId = segmentMediaId(segment);
  const recording = context.primaryAudioMediaIds;
  if (mediaId === PRIMARY_MEDIA_ID && !onAudioTrack) {
    return edit.audio.muted ? [] : [...recording];
  }
  if (isPrimaryMediaId(mediaId)) {
    return !edit.audio.muted && recording.includes(mediaId) ? [mediaId] : [];
  }
  const asset = findMediaAsset(edit, mediaId);
  const audible =
    asset?.kind === "audio" || (asset?.kind === "video" && asset.hasAudio);
  return audible ? [mediaId] : [];
};

/** The recording's level for one of its tracks; 1 for bin media. */
const levelOf = (edit: VideoEdit, mediaId: string): number => {
  if (mediaId === PRIMARY_MICROPHONE_MEDIA_ID) {
    return edit.audio.microphoneGain;
  }
  return isPrimaryMediaId(mediaId) ? edit.audio.systemGain : 1;
};

interface Placement {
  ownerId: string;
  outputStartMs: number;
  sourceStartMs: number;
  sourceEndMs: number;
  fadeInMs: number;
  fadeOutMs: number;
}

const pushSounds = (
  out: SoundSegment[],
  edit: VideoEdit,
  segment: MediaSegment,
  ids: readonly string[],
  placement: Placement
): void => {
  for (const mediaId of ids) {
    const gain = (segment.volume ?? 1) * levelOf(edit, mediaId);
    if (gain <= 0 || placement.sourceEndMs - placement.sourceStartMs < 1) {
      continue;
    }
    out.push({ ...placement, mediaId, speed: segment.speed, gain });
  }
};

const mainSounds = (
  out: SoundSegment[],
  edit: VideoEdit,
  context: SoundContext
): void => {
  if (edit.mainTrack?.muted) {
    return;
  }
  const { clips } = edit;
  const starts = mainClipStarts(clips);
  for (const [index, clip] of clips.entries()) {
    const ids = soundIdsOf(edit, context, clip, false);
    if (ids.length === 0) {
      continue;
    }
    let outputStartMs = starts[index];
    let sourceStartMs = clip.sourceStart;
    let sourceEndMs = clip.sourceEnd;
    let fadeInMs = clip.fadeInMs ?? 0;
    let fadeOutMs = clip.fadeOutMs ?? 0;
    const incoming = index > 0 ? clip.transitionIn : undefined;
    if (incoming) {
      const half = incoming.durationMs / 2;
      const reach = Math.min(half, sourceStartMs / clip.speed);
      sourceStartMs -= reach * clip.speed;
      outputStartMs -= reach;
      fadeInMs = Math.max(fadeInMs, reach + half);
    }
    const outgoing = clips[index + 1]?.transitionIn;
    if (outgoing) {
      const half = outgoing.durationMs / 2;
      const mediaEnd = mediaDurationOf(edit, context, segmentMediaId(clip));
      const reach = Math.max(
        0,
        Math.min(half, (mediaEnd - sourceEndMs) / clip.speed)
      );
      sourceEndMs += reach * clip.speed;
      fadeOutMs = Math.max(fadeOutMs, reach + half);
    }
    pushSounds(out, edit, clip, ids, {
      ownerId: clip.id,
      outputStartMs,
      sourceStartMs,
      sourceEndMs,
      fadeInMs,
      fadeOutMs,
    });
  }
};

/** Every sound of the timeline, main track first, then the tracks in order. */
export const soundSegments = (
  edit: VideoEdit,
  context: SoundContext
): SoundSegment[] => {
  const out: SoundSegment[] = [];
  mainSounds(out, edit, context);
  for (const track of editTracks(edit)) {
    if (track.muted) {
      continue;
    }
    for (const item of track.items) {
      if (item.type !== "media") {
        continue;
      }
      const ids = soundIdsOf(edit, context, item, track.kind === "audio");
      const length = segmentDuration(item);
      pushSounds(out, edit, item, ids, {
        ownerId: item.id,
        outputStartMs: item.start,
        sourceStartMs: item.sourceStart,
        sourceEndMs: item.sourceEnd,
        fadeInMs: Math.min(item.fadeInMs ?? 0, length),
        fadeOutMs: Math.min(item.fadeOutMs ?? 0, length),
      });
    }
  }
  return out;
};
