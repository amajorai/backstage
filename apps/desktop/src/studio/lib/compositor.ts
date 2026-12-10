// The one compositor. The editor's player and the exporter both call
// `drawFrame`, so a frame in the preview is the frame in the exported file.
//
// Pipeline for one frame:
//   1. `layoutFrame`  - where the video and camera sit in the output (per size)
//   2. `frameStateAt` - view, cursor and click rings at a source time (pure)
//   3. `drawFrame`    - paint background, video, cursor, camera, caption

import { roundedRectPath } from "@/studio/lib/canvas-path";
import type { CaptionFrame } from "@/studio/lib/caption-layout";
import { drawCaption } from "@/studio/lib/compositor-caption";
import { drawCover, drawStaticLayer } from "@/studio/lib/compositor-static";
import type {
  Canvas2D,
  ClickRing,
  FrameLayout,
  FrameSources,
  FrameState,
  Rect,
  TransitionLayers,
} from "@/studio/lib/compositor-types";
import type { CursorSampler } from "@/studio/lib/cursor";
import { clamp, easeOutCubic, lerp, toEven } from "@/studio/lib/math";
import { drawTransition } from "@/studio/lib/transition-draw";
import { IDENTITY_VIEW, type ViewState, viewAt } from "@/studio/lib/zoom";
import type {
  AspectRatio,
  CameraSettings,
  CaptureInfo,
  CursorStyle,
  FrameStyle,
  VideoEdit,
} from "@/studio/types";

export type {
  Canvas2D,
  ClickRing,
  CursorFrame,
  FrameLayout,
  FrameSources,
  FrameState,
  Rect,
  SideScene,
  TransitionLayers,
} from "@/studio/lib/compositor-types";

/** Nothing of the recording on screen: no zoom, no cursor. */
export const EMPTY_FRAME_STATE: FrameState = {
  view: IDENTITY_VIEW,
  cursor: null,
  rings: [],
};

const ASPECT_VALUES: Record<Exclude<AspectRatio, "auto">, number> = {
  "16:9": 16 / 9,
  "9:16": 9 / 16,
  "1:1": 1,
  "4:3": 4 / 3,
  "4:5": 4 / 5,
  "21:9": 21 / 9,
};

/** Height of the system arrow cursor in logical pixels. */
const CURSOR_LOGICAL_HEIGHT = 22;
const CAMERA_MARGIN_FRACTION = 0.035;
const CLICK_RING_MS = 520;
const CLICK_SNAP_MS = 90;
const CURSOR_FADE_MS = 300;
const MAX_SMOOTHING_WINDOW_MS = 280;
const PRESSED_CURSOR_SCALE = 0.88;
const OUTSIDE_TOLERANCE = 0.02;

/**
 * Output size in pixels for an aspect ratio. `targetHeight` is the height of
 * the output for landscape ratios and of the shorter side for portrait ones,
 * so "1080" means 1920x1080 at 16:9 and 1080x1920 at 9:16. Sizes are even.
 */
export const resolveOutputSize = (
  aspect: AspectRatio,
  displayWidth: number,
  displayHeight: number,
  targetHeight: number
): { width: number; height: number } => {
  const safeDisplayHeight = Math.max(1, displayHeight);
  const ratio =
    aspect === "auto"
      ? displayWidth / safeDisplayHeight
      : ASPECT_VALUES[aspect];
  if (ratio >= 1) {
    return {
      width: toEven(targetHeight * ratio),
      height: toEven(targetHeight),
    };
  }
  return { width: toEven(targetHeight), height: toEven(targetHeight / ratio) };
};

/** Largest rect with the given aspect ratio centred inside `bounds`. */
const containRect = (bounds: Rect, aspect: number): Rect => {
  const boundsAspect = bounds.width / Math.max(1, bounds.height);
  const width = aspect > boundsAspect ? bounds.width : bounds.height * aspect;
  const height = aspect > boundsAspect ? bounds.width / aspect : bounds.height;
  return {
    x: bounds.x + (bounds.width - width) / 2,
    y: bounds.y + (bounds.height - height) / 2,
    width,
    height,
  };
};

export const layoutFrame = (
  frame: FrameStyle,
  outputWidth: number,
  outputHeight: number,
  displayWidth: number,
  displayHeight: number,
  capture?: CaptureInfo
): FrameLayout => {
  const shortSide = Math.min(outputWidth, outputHeight);
  const framed = frame.background.type !== "none";
  const padding = framed ? clamp(frame.padding, 0, 0.4) * shortSide : 0;
  const video = containRect(
    {
      x: padding,
      y: padding,
      width: outputWidth - padding * 2,
      height: outputHeight - padding * 2,
    },
    displayWidth / Math.max(1, displayHeight)
  );
  const radius = framed
    ? clamp(frame.radius, 0, 0.5) * Math.min(video.width, video.height)
    : 0;
  const scaleFactor = capture?.scaleFactor ?? 1;
  const cursorHeight =
    ((CURSOR_LOGICAL_HEIGHT * scaleFactor) / Math.max(1, displayHeight)) *
    video.height;
  return {
    outputWidth,
    outputHeight,
    video,
    radius,
    cursorHeight,
    cameraMargin: shortSide * CAMERA_MARGIN_FRACTION,
  };
};

/**
 * Everything that changes over time for one frame. Pure: the same edit,
 * sampler and source time always give the same state.
 */
export const frameStateAt = (
  edit: VideoEdit,
  sampler: CursorSampler | null,
  sourceMs: number
): FrameState => {
  const view = edit.zoom.enabled
    ? viewAt(edit.zooms, edit.zoom, sampler, sourceMs)
    : IDENTITY_VIEW;
  if (!(sampler?.hasData && edit.cursor.show)) {
    return { view, cursor: null, rings: [] };
  }

  const windowMs = clamp(edit.cursor.smoothing, 0, 1) * MAX_SMOOTHING_WINDOW_MS;
  let { x, y } = sampler.smooth(sourceMs, windowMs);

  // Land exactly on the clicked spot: near a press, blend the smoothed path
  // into the real press position.
  const press = sampler.nearestPress(sourceMs);
  if (press) {
    const distance = Math.abs(press.t - sourceMs);
    if (distance < CLICK_SNAP_MS) {
      const pull = 1 - distance / CLICK_SNAP_MS;
      x = lerp(x, press.x, pull);
      y = lerp(y, press.y, pull);
    }
  }

  const real = sampler.raw(sourceMs);
  const outside =
    real.x < -OUTSIDE_TOLERANCE ||
    real.x > 1 + OUTSIDE_TOLERANCE ||
    real.y < -OUTSIDE_TOLERANCE ||
    real.y > 1 + OUTSIDE_TOLERANCE;
  let opacity = outside ? 0 : 1;
  const idleLimit = edit.cursor.hideWhenIdleMs;
  if (opacity > 0 && idleLimit > 0) {
    const overtime = sampler.idleFor(sourceMs) - idleLimit;
    opacity = 1 - clamp(overtime / CURSOR_FADE_MS, 0, 1);
  }

  const rings: ClickRing[] = [];
  if (edit.cursor.clickEffect) {
    for (const ring of sampler.pressesBetween(
      sourceMs - CLICK_RING_MS,
      sourceMs + 1
    )) {
      rings.push({
        x: ring.x,
        y: ring.y,
        progress: clamp((sourceMs - ring.t) / CLICK_RING_MS, 0, 1),
      });
    }
  }

  return {
    view,
    cursor: {
      x,
      y,
      opacity,
      scale: sampler.isPressed(sourceMs) ? PRESSED_CURSOR_SCALE : 1,
    },
    rings,
  };
};

/** Output position of a point given in recording coordinates (0 to 1). */
export const recordingToOutput = (
  layout: FrameLayout,
  view: ViewState,
  x: number,
  y: number
): { x: number; y: number } => ({
  x: layout.video.x + ((x - view.cx) * view.scale + 0.5) * layout.video.width,
  y: layout.video.y + ((y - view.cy) * view.scale + 0.5) * layout.video.height,
});

/** Where the camera bubble is drawn, or null when it is hidden. */
export const cameraRect = (
  layout: FrameLayout,
  camera: CameraSettings,
  view: ViewState
): Rect | null => {
  if (!camera.show) {
    return null;
  }
  const shortSide = Math.min(layout.outputWidth, layout.outputHeight);
  const shrink = lerp(1, clamp(camera.scaleDuringZoom, 0.5, 1), view.amount);
  const side = clamp(camera.size, 0.08, 0.5) * shortSide * shrink;
  if (camera.position) {
    return {
      x: camera.position.x * layout.outputWidth - side / 2,
      y: camera.position.y * layout.outputHeight - side / 2,
      width: side,
      height: side,
    };
  }
  const margin = layout.cameraMargin;
  const left = camera.corner.endsWith("left");
  const top = camera.corner.startsWith("top");
  return {
    x: left ? margin : layout.outputWidth - margin - side,
    y: top ? margin : layout.outputHeight - margin - side,
    width: side,
    height: side,
  };
};

const drawVideo = (
  ctx: Canvas2D,
  layout: FrameLayout,
  sources: FrameSources,
  view: ViewState
): void => {
  const { video, radius } = layout;

  ctx.save();
  roundedRectPath(ctx, video, radius);
  ctx.clip();
  // The picture covers the whole rectangle, so black only stands in for a
  // missing one. Filling under it as well would darken a fading transition.
  if (
    !sources.display ||
    sources.displayWidth <= 0 ||
    sources.displayHeight <= 0
  ) {
    ctx.fillStyle = "#000000";
    ctx.fillRect(video.x, video.y, video.width, video.height);
  } else {
    const cropWidth = sources.displayWidth / view.scale;
    const cropHeight = sources.displayHeight / view.scale;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      sources.display,
      view.cx * sources.displayWidth - cropWidth / 2,
      view.cy * sources.displayHeight - cropHeight / 2,
      cropWidth,
      cropHeight,
      video.x,
      video.y,
      video.width,
      video.height
    );
  }
  ctx.restore();
};

// Arrow outline with the tip at (0, 0) and a height of 1.
const ARROW_POINTS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, 0.82],
  [0.19, 0.64],
  [0.33, 0.96],
  [0.45, 0.91],
  [0.31, 0.6],
  [0.57, 0.6],
];

const drawCursorShape = (
  ctx: Canvas2D,
  style: CursorStyle,
  height: number
): void => {
  ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
  ctx.shadowBlur = height * 0.18;
  ctx.shadowOffsetY = height * 0.06;
  if (style === "circle") {
    ctx.beginPath();
    ctx.arc(0, 0, height * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.lineWidth = height * 0.06;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.55)";
    ctx.stroke();
    return;
  }
  ctx.beginPath();
  for (const [index, [px, py]] of ARROW_POINTS.entries()) {
    if (index === 0) {
      ctx.moveTo(px * height, py * height);
    } else {
      ctx.lineTo(px * height, py * height);
    }
  }
  ctx.closePath();
  ctx.lineJoin = "round";
  ctx.lineWidth = height * 0.085;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();
  ctx.shadowColor = "transparent";
  ctx.fillStyle = "#111111";
  ctx.fill();
};

const drawCursorLayer = (
  ctx: Canvas2D,
  layout: FrameLayout,
  edit: VideoEdit,
  state: FrameState
): void => {
  const { view } = state;
  const height =
    layout.cursorHeight * clamp(edit.cursor.size, 0.5, 4) * view.scale;

  ctx.save();
  roundedRectPath(ctx, layout.video, layout.radius);
  ctx.clip();

  for (const ring of state.rings) {
    const centre = recordingToOutput(layout, view, ring.x, ring.y);
    const grow = easeOutCubic(ring.progress);
    ctx.beginPath();
    ctx.arc(centre.x, centre.y, height * lerp(0.35, 1.5, grow), 0, Math.PI * 2);
    ctx.lineWidth = height * 0.12 * (1 - grow * 0.6);
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.75 * (1 - ring.progress)})`;
    ctx.stroke();
  }

  const { cursor } = state;
  if (cursor && cursor.opacity > 0) {
    const tip = recordingToOutput(layout, view, cursor.x, cursor.y);
    ctx.save();
    ctx.globalAlpha = cursor.opacity;
    ctx.translate(tip.x, tip.y);
    ctx.scale(cursor.scale, cursor.scale);
    drawCursorShape(ctx, edit.cursor.style, height);
    ctx.restore();
  }
  ctx.restore();
};

const CAMERA_RADIUS_BY_SHAPE: Record<CameraSettings["shape"], number> = {
  circle: 0.5,
  rounded: 0.22,
  square: 0.04,
};

const drawCamera = (
  ctx: Canvas2D,
  layout: FrameLayout,
  camera: CameraSettings,
  sources: FrameSources,
  view: ViewState
): void => {
  const rect = cameraRect(layout, camera, view);
  if (!(rect && sources.camera)) {
    return;
  }
  const radius = rect.width * CAMERA_RADIUS_BY_SHAPE[camera.shape];

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.4)";
  ctx.shadowBlur = rect.width * 0.12;
  ctx.shadowOffsetY = rect.width * 0.04;
  ctx.fillStyle = "#000000";
  roundedRectPath(ctx, rect, radius);
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundedRectPath(ctx, rect, radius);
  ctx.clip();
  if (camera.mirror) {
    ctx.translate(rect.x * 2 + rect.width, 0);
    ctx.scale(-1, 1);
  }
  drawCover(
    ctx,
    sources.camera,
    sources.cameraWidth ?? rect.width,
    sources.cameraHeight ?? rect.height,
    rect
  );
  ctx.restore();
};

/** Both clips of a transition, each with its own video, zoom and cursor. */
const drawTransitionLayers = (
  ctx: Canvas2D,
  layout: FrameLayout,
  edit: VideoEdit,
  layers: TransitionLayers
): void => {
  ctx.save();
  roundedRectPath(ctx, layout.video, layout.radius);
  ctx.clip();
  drawTransition(ctx, layout.video, layers.look, (side, rect) => {
    const scene = layers[side];
    const sideLayout: FrameLayout = {
      ...layout,
      video: rect,
      radius: 0,
      cursorHeight:
        layout.cursorHeight * (rect.width / Math.max(1, layout.video.width)),
    };
    drawVideo(ctx, sideLayout, scene.sources, scene.state.view);
    drawCursorLayer(ctx, sideLayout, edit, scene.state);
  });
  ctx.restore();
};

/**
 * Paints one frame. The context is expected to be `layout.outputWidth` by
 * `layout.outputHeight` pixels; for a preview at a smaller size, build the
 * layout for that smaller size (every measure in it scales with the output).
 * `caption` is the caption line showing at this moment and the time to draw
 * it at, if any; it is drawn only while captions are switched on. With
 * `transition`, its two clips take the place of the video and cursor of
 * `sources` and `state`; the camera and
 * caption still follow `sources` and `state` (the clip under the playhead).
 */
export const drawFrame = (
  ctx: Canvas2D,
  layout: FrameLayout,
  edit: VideoEdit,
  sources: FrameSources,
  state: FrameState,
  caption: CaptionFrame | null = null,
  transition: TransitionLayers | null = null
): void => {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  drawStaticLayer(ctx, layout, edit.frame, sources);
  if (transition) {
    drawTransitionLayers(ctx, layout, edit, transition);
  } else {
    drawVideo(ctx, layout, sources, state.view);
    drawCursorLayer(ctx, layout, edit, state);
  }
  drawCamera(ctx, layout, edit.camera, sources, state.view);
  if (caption && edit.captions?.enabled) {
    drawCaption(ctx, layout, edit.captions, caption);
  }
  ctx.restore();
};
