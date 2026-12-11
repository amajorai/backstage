// One output frame of the timeline for the compositor, shared by the preview
// and the export: what the timeline shows there (`frameAt`), the zoom and
// cursor of each clip on screen, and the transition's look. The caller hands
// in the decoded picture of each clip; `drawPlannedFrame` paints it all.

import type { CaptionFrame } from "@/studio/lib/caption-layout";
import {
  type Canvas2D,
  drawFrame,
  EMPTY_FRAME_STATE,
  type FrameLayout,
  type FrameSources,
  type FrameState,
  frameStateAt,
  type TransitionLayers,
} from "@/studio/lib/compositor";
import { drawCaption } from "@/studio/lib/compositor-caption";
import { drawTitles } from "@/studio/lib/compositor-text";
import type { CursorSampler } from "@/studio/lib/cursor";
import {
  frameAt,
  type MainFrame,
  recordingTimeAt,
  type TimelineFrame,
} from "@/studio/lib/editing/frame";
import {
  isRecordingFootage,
  type TimelineBounds,
} from "@/studio/lib/editing/media";
import {
  type TransitionLook,
  transitionLook,
} from "@/studio/lib/transition-look";
import type { VideoEdit } from "@/studio/types";

/** One clip on screen: which picture it needs and its zoom and cursor. */
export interface PlannedPicture {
  /** The clip's id: the key its decoded picture is looked up by. */
  key: string;
  mediaId: string;
  sourceMs: number;
  state: FrameState;
}

export interface FramePlan {
  frame: TimelineFrame;
  /** The clip under the playhead, or null in a gap or with the track hidden. */
  main: PlannedPicture | null;
  /** Recording time under the playhead (camera, zoom, cursor), or null. */
  recordingMs: number | null;
  transition: {
    look: TransitionLook;
    from: PlannedPicture;
    to: PlannedPicture;
  } | null;
}

/** A decoded picture, valid while the frame is drawn. */
export interface Picture {
  image: CanvasImageSource;
  width: number;
  height: number;
}

const planPicture = (
  edit: VideoEdit,
  sampler: CursorSampler | null,
  side: MainFrame
): PlannedPicture => ({
  key: side.clip.id,
  mediaId: side.mediaId,
  sourceMs: side.sourceMs,
  state: isRecordingFootage(side.clip)
    ? frameStateAt(edit, sampler, side.sourceMs)
    : EMPTY_FRAME_STATE,
});

/** Everything about the frame at `outputMs` except the pixels of the pictures. */
export const planFrame = (
  edit: VideoEdit,
  bounds: TimelineBounds,
  sampler: CursorSampler | null,
  outputMs: number
): FramePlan => {
  const frame = frameAt(edit, bounds, outputMs);
  const recording = frame.main ? recordingTimeAt(edit, outputMs) : null;
  const { transition } = frame;
  return {
    frame,
    main: frame.main ? planPicture(edit, sampler, frame.main) : null,
    recordingMs: recording?.sourceMs ?? null,
    transition: transition
      ? {
          look: transitionLook(transition.transition.type, transition.progress),
          from: planPicture(edit, sampler, transition.from),
          to: planPicture(edit, sampler, transition.to),
        }
      : null,
  };
};

/** The pictures the frame draws: both sides of a transition, else the main clip. */
export const plannedPictures = (plan: FramePlan): PlannedPicture[] => {
  if (plan.transition) {
    return [plan.transition.from, plan.transition.to];
  }
  return plan.main ? [plan.main] : [];
};

type BaseSources = Omit<
  FrameSources,
  "display" | "displayWidth" | "displayHeight"
>;

const withPicture = (
  base: BaseSources,
  picture: Picture | null
): FrameSources => ({
  ...base,
  display: picture?.image ?? null,
  displayWidth: picture?.width ?? 0,
  displayHeight: picture?.height ?? 0,
});

/**
 * Paints a planned frame. `base` holds the camera and the background,
 * `pictureOf` the decoded picture of a clip (null shows black). Titles of the
 * overlay tracks are drawn over the video, the caption over everything.
 */
export const drawPlannedFrame = (
  ctx: Canvas2D,
  layout: FrameLayout,
  edit: VideoEdit,
  plan: FramePlan,
  base: BaseSources,
  pictureOf: (picture: PlannedPicture) => Picture | null,
  caption: CaptionFrame | null
): void => {
  const { transition } = plan;
  // In a transition the two sides take the place of the main picture.
  const main = plan.main && !transition ? pictureOf(plan.main) : null;
  const layers: TransitionLayers | null = transition
    ? {
        look: transition.look,
        from: {
          sources: withPicture(base, pictureOf(transition.from)),
          state: transition.from.state,
        },
        to: {
          sources: withPicture(base, pictureOf(transition.to)),
          state: transition.to.state,
        },
      }
    : null;
  drawFrame(
    ctx,
    layout,
    edit,
    withPicture(base, main),
    plan.main?.state ?? EMPTY_FRAME_STATE,
    null,
    layers
  );
  // Titles sit over the video and the camera; captions stay on top of all.
  drawTitles(ctx, layout, plan.frame.overlays);
  if (caption && edit.captions?.enabled) {
    ctx.save();
    ctx.globalAlpha = 1;
    drawCaption(ctx, layout, edit.captions, caption);
    ctx.restore();
  }
};
