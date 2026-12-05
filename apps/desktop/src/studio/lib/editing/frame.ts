// What the timeline shows at an output time, for the compositor (preview and
// export): the main-track clip or the transition between two clips, and the
// overlay items in drawing order. Plus the timeline's length, the output
// frame's base size and the recording time under the playhead. Pure.

import {
  mainClipAt,
  mainClipStarts,
  mainTrackDuration,
} from "@/studio/lib/editing/main-track";
import {
  editTracks,
  isRecordingFootage,
  isStillSegment,
  mediaDurationOf,
  resolveMedia,
  segmentHasPicture,
  segmentMediaId,
  type TimelineBounds,
} from "@/studio/lib/editing/media";
import { segmentSourceAt } from "@/studio/lib/editing/segments";
import { itemDuration, itemEnd } from "@/studio/lib/editing/tracks";
import { clamp } from "@/studio/lib/math";
import type {
  Clip,
  MediaSegment,
  StudioProject,
  Track,
  TrackItem,
  Transition,
  VideoEdit,
} from "@/studio/types";

/** Length of the edited video: the main track or the last item, whichever ends later. */
export const timelineDuration = (edit: VideoEdit): number => {
  let end = mainTrackDuration(edit.clips);
  for (const track of editTracks(edit)) {
    for (const item of track.items) {
      end = Math.max(end, itemEnd(item));
    }
  }
  return end;
};

export interface MainFrame {
  clip: Clip;
  index: number;
  mediaId: string;
  still: boolean;
  /** Output time since the clip started (negative or past its length in a transition). */
  localMs: number;
  /** Media source time to show, inside the media. */
  sourceMs: number;
}

export interface TransitionFrame {
  transition: Transition;
  /** 0 when the transition starts, 1 when it ends. */
  progress: number;
  /** The outgoing clip, playing on past its out point. */
  from: MainFrame;
  /** The incoming clip, starting before its in point. */
  to: MainFrame;
}

export interface ItemFrame {
  track: Track;
  trackIndex: number;
  item: TrackItem;
  localMs: number;
  /** Media source time for media items, null for text and shapes. */
  sourceMs: number | null;
  /** Progress of the entry animation, 0 to 1 (1 without one). */
  enter: number;
  /** Progress of the exit animation, 0 to 1 (0 without one). */
  exit: number;
}

export interface TimelineFrame {
  outputMs: number;
  /** The main-track clip under the time; null in a gap past its end or when hidden. */
  main: MainFrame | null;
  /** Set while a transition plays; the compositor then draws it instead of `main`. */
  transition: TransitionFrame | null;
  /** Visible overlay items, bottom first. */
  overlays: ItemFrame[];
}

/** Source time of a segment `localMs` after its start, kept inside its media. */
const sourceInMedia = (
  edit: VideoEdit,
  bounds: TimelineBounds,
  segment: MediaSegment,
  localMs: number,
  still: boolean
): number => {
  const sourceMs = segmentSourceAt(segment, localMs, still);
  const end = mediaDurationOf(edit, bounds, segmentMediaId(segment));
  return clamp(sourceMs, 0, Number.isFinite(end) ? end : sourceMs);
};

const mainFrame = (
  edit: VideoEdit,
  bounds: TimelineBounds,
  clip: Clip,
  index: number,
  localMs: number
): MainFrame => {
  const still = isStillSegment(edit, clip);
  return {
    clip,
    index,
    mediaId: segmentMediaId(clip),
    still,
    localMs,
    sourceMs: sourceInMedia(edit, bounds, clip, localMs, still),
  };
};

const transitionAt = (
  edit: VideoEdit,
  bounds: TimelineBounds,
  outputMs: number
): TransitionFrame | null => {
  const { clips } = edit;
  const starts = mainClipStarts(clips);
  for (let index = 1; index < clips.length; index++) {
    const transition = clips[index].transitionIn;
    if (!transition) {
      continue;
    }
    const cut = starts[index];
    const half = transition.durationMs / 2;
    if (outputMs >= cut - half && outputMs < cut + half) {
      return {
        transition,
        progress: (outputMs - (cut - half)) / transition.durationMs,
        from: mainFrame(
          edit,
          bounds,
          clips[index - 1],
          index - 1,
          outputMs - starts[index - 1]
        ),
        to: mainFrame(edit, bounds, clips[index], index, outputMs - cut),
      };
    }
  }
  return null;
};

const animationProgress = (
  localMs: number,
  durationMs: number | undefined,
  fallback: number
): number =>
  durationMs && durationMs > 0 ? clamp(localMs / durationMs, 0, 1) : fallback;

const itemFrame = (
  edit: VideoEdit,
  bounds: TimelineBounds,
  track: Track,
  trackIndex: number,
  item: TrackItem,
  outputMs: number
): ItemFrame => {
  const localMs = outputMs - item.start;
  const length = itemDuration(item);
  const exitLength = item.animationOut?.durationMs;
  return {
    track,
    trackIndex,
    item,
    localMs,
    sourceMs:
      item.type === "media"
        ? sourceInMedia(edit, bounds, item, localMs, isStillSegment(edit, item))
        : null,
    enter: animationProgress(localMs, item.animationIn?.durationMs, 1),
    exit: exitLength
      ? animationProgress(localMs - (length - exitLength), exitLength, 0)
      : 0,
  };
};

/** Everything the compositor draws at an output time. */
export const frameAt = (
  edit: VideoEdit,
  bounds: TimelineBounds,
  outputMs: number
): TimelineFrame => {
  const mainHidden = edit.mainTrack?.hidden === true;
  const position = mainHidden ? null : mainClipAt(edit.clips, outputMs);
  const main = position
    ? mainFrame(edit, bounds, position.clip, position.index, position.localMs)
    : null;
  const transition = mainHidden ? null : transitionAt(edit, bounds, outputMs);
  const overlays: ItemFrame[] = [];
  for (const [trackIndex, track] of editTracks(edit).entries()) {
    if (track.kind !== "overlay" || track.hidden) {
      continue;
    }
    for (const item of track.items) {
      if (outputMs >= item.start && outputMs < itemEnd(item)) {
        overlays.push(
          itemFrame(edit, bounds, track, trackIndex, item, outputMs)
        );
      }
    }
  }
  return { outputMs, main, transition, overlays };
};

/** Size of the output frame before an export size is chosen. */
const FALLBACK_SIZE = { width: 1920, height: 1080 };

/**
 * Pixel size that "auto" aspect and the preview's resolution start from:
 * the recording's, else the first picture on the main track's, else 1080p.
 */
export const canvasBaseSize = (
  project: Pick<StudioProject, "sources" | "kind">,
  edit: VideoEdit
): { width: number; height: number } => {
  const { display } = project.sources;
  if (display && display.width > 0 && display.height > 0) {
    return { width: display.width, height: display.height };
  }
  for (const clip of edit.clips) {
    if (!segmentHasPicture(edit, clip)) {
      continue;
    }
    const media = resolveMedia(project, edit, segmentMediaId(clip));
    if (media && media.width > 0 && media.height > 0) {
      return { width: media.width, height: media.height };
    }
  }
  return { ...FALLBACK_SIZE };
};

/**
 * Recording time shown at an output time: the main-track clip there plays
 * the recording forward. Null over other media, freeze frames and reversed
 * clips (zooms, cursor and captions are in recording time).
 */
export const recordingTimeAt = (
  edit: VideoEdit,
  outputMs: number
): { sourceMs: number; clip: Clip } | null => {
  const position = mainClipAt(edit.clips, outputMs);
  if (!position) {
    return null;
  }
  const { clip, localMs } = position;
  if (!isRecordingFootage(clip)) {
    return null;
  }
  return {
    sourceMs: clamp(
      segmentSourceAt(clip, localMs, false),
      clip.sourceStart,
      clip.sourceEnd
    ),
    clip,
  };
};
