// What the player's media elements do at an output time. Pure.
//
// A "voice" is one clip's picture or one sound segment, at a source time. In
// a transition two clips show at once, and a crossfade plays two pieces of
// the same sound file at once, so a file may need several elements: each
// voice gets a lane (one element per lane and file), and keeps it for as long
// as it plays, so an element is only ever moved to a new place when it takes
// on another voice. While playing, the next voice is prepared a little ahead
// (paused on its first frame) so a cut or a transition starts without a seek.

import type { MainFrame, TimelineFrame } from "@/studio/lib/editing/frame";
import { mainClipStarts } from "@/studio/lib/editing/main-track";
import {
  isStillSegment,
  mediaDurationOf,
  segmentMediaId,
  type TimelineBounds,
} from "@/studio/lib/editing/media";
import {
  segmentDuration,
  segmentSourceAt,
} from "@/studio/lib/editing/segments";
import type { SoundSegment } from "@/studio/lib/editing/sound";
import { clamp } from "@/studio/lib/math";
import type { Clip, VideoEdit } from "@/studio/types";

/** How far ahead the next voice is prepared while playing. */
export const PREROLL_MS = 600;

export interface PlaybackVoice {
  /** Same voice from one frame to the next: the clip or segment and its media. */
  key: string;
  /** Media file the voice plays (a `PRIMARY_*` id or an asset id). */
  mediaId: string;
  /** Source time (recording time for `PRIMARY_*` ids). */
  sourceMs: number;
  speed: number;
  /** 0 to any gain; pictures are 0. */
  volume: number;
  /** False holds `sourceMs` still: a frozen picture or a voice prepared ahead. */
  running: boolean;
}

/** Key of a sound segment's voice. */
export const soundKey = (segment: Pick<SoundSegment, "ownerId" | "mediaId">) =>
  `${segment.ownerId}|${segment.mediaId}`;

/**
 * 0 to 1: how loud a segment is `localMs` after it starts, with linear fades
 * in and out (the export's `afade` curve).
 */
export const fadeEnvelope = (
  lengthMs: number,
  fadeInMs: number,
  fadeOutMs: number,
  localMs: number
): number => {
  let level = 1;
  if (fadeInMs > 0) {
    level = Math.min(level, localMs / fadeInMs);
  }
  if (fadeOutMs > 0) {
    level = Math.min(level, (lengthMs - localMs) / fadeOutMs);
  }
  return clamp(level, 0, 1);
};

/** Output range in which a main-track clip shows, transitions included. */
const clipWindows = (
  clips: readonly Clip[]
): { start: number; end: number }[] => {
  const starts = mainClipStarts(clips);
  return clips.map((clip, index) => {
    const incoming = index > 0 ? clip.transitionIn : undefined;
    const outgoing = clips[index + 1]?.transitionIn;
    return {
      start: starts[index] - (incoming ? incoming.durationMs / 2 : 0),
      end:
        starts[index] +
        segmentDuration(clip) +
        (outgoing ? outgoing.durationMs / 2 : 0),
    };
  });
};

/**
 * Pictures of the main track at `frame`: the clip on screen, or both clips
 * of a transition, plus (with `prerollMs`) each clip that starts showing
 * within that time, held on its first frame.
 */
export const pictureVoices = (
  edit: VideoEdit,
  bounds: TimelineBounds,
  frame: TimelineFrame,
  prerollMs: number
): PlaybackVoice[] => {
  let shown: MainFrame[] = [];
  if (frame.transition) {
    shown = [frame.transition.from, frame.transition.to];
  } else if (frame.main) {
    shown = [frame.main];
  }
  const voices: PlaybackVoice[] = shown.map((side) => ({
    key: side.clip.id,
    mediaId: side.mediaId,
    sourceMs: side.sourceMs,
    speed: side.clip.speed,
    volume: 0,
    running: !(side.still || side.clip.reversed),
  }));
  if (prerollMs <= 0 || edit.mainTrack?.hidden) {
    return voices;
  }
  const starts = mainClipStarts(edit.clips);
  for (const [index, window] of clipWindows(edit.clips).entries()) {
    const ahead = window.start - frame.outputMs;
    if (!(ahead > 0 && ahead <= prerollMs)) {
      continue;
    }
    const clip = edit.clips[index];
    const mediaId = segmentMediaId(clip);
    const still = isStillSegment(edit, clip);
    const sourceMs = segmentSourceAt(clip, window.start - starts[index], still);
    const mediaEnd = mediaDurationOf(edit, bounds, mediaId);
    voices.push({
      key: clip.id,
      mediaId,
      sourceMs: clamp(
        sourceMs,
        0,
        Number.isFinite(mediaEnd) ? mediaEnd : sourceMs
      ),
      speed: clip.speed,
      volume: 0,
      running: false,
    });
  }
  return voices;
};

/**
 * Sounds playing at `outputMs`, with their volume at that moment, plus
 * (with `prerollMs`) each sound that starts within that time, silent and held
 * on its first sample.
 */
export const soundVoices = (
  segments: readonly SoundSegment[],
  outputMs: number,
  prerollMs: number
): PlaybackVoice[] => {
  const voices: PlaybackVoice[] = [];
  for (const segment of segments) {
    const lengthMs =
      (segment.sourceEndMs - segment.sourceStartMs) / segment.speed;
    const localMs = outputMs - segment.outputStartMs;
    const base = {
      key: soundKey(segment),
      mediaId: segment.mediaId,
      speed: segment.speed,
    };
    if (localMs >= 0 && localMs < lengthMs) {
      voices.push({
        ...base,
        sourceMs: segment.sourceStartMs + localMs * segment.speed,
        volume:
          segment.gain *
          fadeEnvelope(lengthMs, segment.fadeInMs, segment.fadeOutMs, localMs),
        running: true,
      });
    } else if (localMs < 0 && -localMs <= prerollMs) {
      voices.push({
        ...base,
        sourceMs: segment.sourceStartMs,
        volume: 0,
        running: false,
      });
    }
  }
  return voices;
};

/**
 * Lane of each voice of one media file: a voice keeps the lane it had, a new
 * one takes the lowest lane nobody holds.
 */
export const assignLanes = (
  previous: ReadonlyMap<string, number>,
  keys: readonly string[]
): Map<string, number> => {
  const lanes = new Map<string, number>();
  const taken = new Set<number>();
  for (const key of keys) {
    const lane = previous.get(key);
    if (lane !== undefined && !taken.has(lane)) {
      lanes.set(key, lane);
      taken.add(lane);
    }
  }
  for (const key of keys) {
    if (lanes.has(key)) {
      continue;
    }
    let lane = 0;
    while (taken.has(lane)) {
      lane++;
    }
    lanes.set(key, lane);
    taken.add(lane);
  }
  return lanes;
};

/** Voices grouped by media file, in the order they came. */
export const voicesByMedia = (
  voices: readonly PlaybackVoice[]
): Map<string, PlaybackVoice[]> => {
  const groups = new Map<string, PlaybackVoice[]>();
  for (const voice of voices) {
    const group = groups.get(voice.mediaId);
    if (group) {
      group.push(voice);
    } else {
      groups.set(voice.mediaId, [voice]);
    }
  }
  return groups;
};
