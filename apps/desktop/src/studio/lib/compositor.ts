// The one compositor. The editor's player and the exporter both call
// `drawFrame`, so a frame in the preview is the frame in the exported file.
//
// Pipeline for one frame:
//   1. `layoutFrame`  - where the video and camera sit in the output (per size)
//   2. `frameStateAt` - view, cursor and click rings at a source time (pure)
//   3. `drawFrame`    - paint background, video, cursor, camera, caption

import type { CursorSampler } from "@/studio/lib/cursor";
import { clamp, easeOutCubic, lerp, toEven } from "@/studio/lib/math";
import { IDENTITY_VIEW, type ViewState, viewAt } from "@/studio/lib/zoom";
import type {
  AspectRatio,
  BackgroundStyle,
  CameraSettings,
  CaptionSettings,
  CaptureInfo,
  CursorStyle,
  FrameStyle,
  VideoEdit,
} from "@/studio/types";

export type Canvas2D =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FrameLayout {
  outputWidth: number;
  outputHeight: number;
  /** Where the screen recording is drawn. */
  video: Rect;
  /** Corner radius of the video in output pixels. */
  radius: number;
  /** Height of the drawn cursor in output pixels at zoom 1 and size 1. */
  cursorHeight: number;
  /** Margin between the camera bubble and the frame edge. */
  cameraMargin: number;
}

export interface FrameSources {
  display: CanvasImageSource | null;
  displayWidth: number;
  displayHeight: number;
  camera?: CanvasImageSource | null;
  cameraWidth?: number;
  cameraHeight?: number;
  backgroundImage?: CanvasImageSource | null;
  backgroundWidth?: number;
  backgroundHeight?: number;
}

export interface CursorFrame {
  /** Position normalized to the recording. */
  x: number;
  y: number;
  opacity: number;
  /** 1 normally, slightly below 1 while the button is held. */
  scale: number;
}

export interface ClickRing {
  x: number;
  y: number;
  /** 0 at the press, 1 when the ring has faded out. */
  progress: number;
}

export interface FrameState {
  view: ViewState;
  cursor: CursorFrame | null;
  rings: ClickRing[];
}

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

// ---------------------------------------------------------------------------
// Painting
// ---------------------------------------------------------------------------

const roundedRectPath = (ctx: Canvas2D, rect: Rect, radius: number): void => {
  const r = clamp(radius, 0, Math.min(rect.width, rect.height) / 2);
  ctx.beginPath();
  ctx.moveTo(rect.x + r, rect.y);
  ctx.arcTo(
    rect.x + rect.width,
    rect.y,
    rect.x + rect.width,
    rect.y + rect.height,
    r
  );
  ctx.arcTo(
    rect.x + rect.width,
    rect.y + rect.height,
    rect.x,
    rect.y + rect.height,
    r
  );
  ctx.arcTo(rect.x, rect.y + rect.height, rect.x, rect.y, r);
  ctx.arcTo(rect.x, rect.y, rect.x + rect.width, rect.y, r);
  ctx.closePath();
};

/** Draws `source` so it covers `target`, cropping what does not fit. */
const drawCover = (
  ctx: Canvas2D,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  target: Rect
): void => {
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    return;
  }
  const scale = Math.max(
    target.width / sourceWidth,
    target.height / sourceHeight
  );
  const cropWidth = target.width / scale;
  const cropHeight = target.height / scale;
  ctx.drawImage(
    source,
    (sourceWidth - cropWidth) / 2,
    (sourceHeight - cropHeight) / 2,
    cropWidth,
    cropHeight,
    target.x,
    target.y,
    target.width,
    target.height
  );
};

const drawBackground = (
  ctx: Canvas2D,
  layout: FrameLayout,
  background: BackgroundStyle,
  sources: FrameSources
): void => {
  const { outputWidth: width, outputHeight: height } = layout;
  const full: Rect = { x: 0, y: 0, width, height };
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, width, height);

  if (background.type === "color") {
    ctx.fillStyle = background.color;
    ctx.fillRect(0, 0, width, height);
    return;
  }
  if (background.type === "gradient") {
    // CSS convention: 0deg points up, 90deg points right.
    const radians = (background.angle * Math.PI) / 180;
    const dx = Math.sin(radians);
    const dy = -Math.cos(radians);
    const reach = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
    const gradient = ctx.createLinearGradient(
      width / 2 - dx * reach,
      height / 2 - dy * reach,
      width / 2 + dx * reach,
      height / 2 + dy * reach
    );
    gradient.addColorStop(0, background.from);
    gradient.addColorStop(1, background.to);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    return;
  }
  if (background.type === "image" && sources.backgroundImage) {
    const blur = Math.max(0, background.blur) * Math.min(width, height) * 0.01;
    ctx.save();
    if (blur > 0 && "filter" in ctx) {
      ctx.filter = `blur(${blur}px)`;
    }
    // Draw past the edges so a blurred image has no transparent border.
    const bleed = blur * 2;
    drawCover(
      ctx,
      sources.backgroundImage,
      sources.backgroundWidth ?? width,
      sources.backgroundHeight ?? height,
      {
        x: full.x - bleed,
        y: full.y - bleed,
        width: full.width + bleed * 2,
        height: full.height + bleed * 2,
      }
    );
    ctx.restore();
  }
};

/** Drop shadow under the video. Part of the static layer. */
const drawVideoShadow = (
  ctx: Canvas2D,
  layout: FrameLayout,
  frame: FrameStyle
): void => {
  const { video, radius } = layout;
  const framed = frame.background.type !== "none";
  const shadow = clamp(frame.shadow, 0, 1);
  if (!(framed && shadow > 0)) {
    return;
  }
  const blur = Math.min(video.width, video.height) * 0.08 * shadow;
  ctx.save();
  ctx.shadowColor = `rgba(0, 0, 0, ${0.55 * shadow})`;
  ctx.shadowBlur = blur;
  ctx.shadowOffsetY = blur * 0.35;
  ctx.fillStyle = "#000000";
  roundedRectPath(ctx, video, radius);
  ctx.fill();
  ctx.restore();
};

// ---------------------------------------------------------------------------
// Static layer: the background and the video's shadow do not change from one
// frame to the next, and a blurred image or a large shadow blur costs far more
// than everything else in the frame. They are painted once into a canvas of
// their own and copied from there. The copy is 1:1 and opaque, so a frame with
// the cache is the same pixels as a frame without it.
// ---------------------------------------------------------------------------

type LayerCanvas = OffscreenCanvas | HTMLCanvasElement;

interface StaticSignature {
  background: BackgroundStyle;
  shadow: number;
  image: CanvasImageSource | null;
  outputWidth: number;
  outputHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}

interface StaticLayerSlot {
  /** What `canvas` holds, or null when nothing is cached. */
  cached: StaticSignature | null;
  canvas: LayerCanvas | null;
  /** What the last frame painted directly. */
  last: StaticSignature | null;
}

const staticLayers = new WeakMap<Canvas2D, StaticLayerSlot>();

const staticSignature = (
  layout: FrameLayout,
  frame: FrameStyle,
  sources: FrameSources
): StaticSignature => ({
  background: frame.background,
  shadow: frame.shadow,
  image:
    frame.background.type === "image"
      ? (sources.backgroundImage ?? null)
      : null,
  outputWidth: layout.outputWidth,
  outputHeight: layout.outputHeight,
  x: layout.video.x,
  y: layout.video.y,
  width: layout.video.width,
  height: layout.video.height,
  radius: layout.radius,
});

const sameSignature = (
  a: StaticSignature | null,
  b: StaticSignature
): boolean =>
  a !== null &&
  a.background === b.background &&
  a.shadow === b.shadow &&
  a.image === b.image &&
  a.outputWidth === b.outputWidth &&
  a.outputHeight === b.outputHeight &&
  a.x === b.x &&
  a.y === b.y &&
  a.width === b.width &&
  a.height === b.height &&
  a.radius === b.radius;

const createLayerCanvas = (
  width: number,
  height: number
): LayerCanvas | null => {
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height);
  }
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  return null;
};

/** True when painting the layer costs more than copying it. */
const isWorthCaching = (frame: FrameStyle, sources: FrameSources): boolean => {
  const { background } = frame;
  if (background.type === "none") {
    return false;
  }
  if (background.type === "image") {
    return Boolean(sources.backgroundImage) || frame.shadow > 0;
  }
  // A flat color or a gradient alone is as cheap to fill as to copy.
  return frame.shadow > 0;
};

const paintStaticLayer = (
  ctx: Canvas2D,
  layout: FrameLayout,
  frame: FrameStyle,
  sources: FrameSources
): void => {
  drawBackground(ctx, layout, frame.background, sources);
  drawVideoShadow(ctx, layout, frame);
};

/**
 * Background and shadow, from the cache when the same layer was painted for
 * the frame before. A layer that changes every frame (a slider being dragged)
 * is painted directly, so a drag never pays for a cache it throws away.
 */
const drawStaticLayer = (
  ctx: Canvas2D,
  layout: FrameLayout,
  frame: FrameStyle,
  sources: FrameSources
): void => {
  if (!isWorthCaching(frame, sources)) {
    paintStaticLayer(ctx, layout, frame, sources);
    return;
  }
  let slot = staticLayers.get(ctx);
  if (!slot) {
    slot = { cached: null, canvas: null, last: null };
    staticLayers.set(ctx, slot);
  }
  const signature = staticSignature(layout, frame, sources);
  if (slot.canvas && sameSignature(slot.cached, signature)) {
    ctx.drawImage(slot.canvas, 0, 0);
    return;
  }
  if (sameSignature(slot.last, signature)) {
    const { outputWidth, outputHeight } = layout;
    let { canvas } = slot;
    if (
      !canvas ||
      canvas.width !== outputWidth ||
      canvas.height !== outputHeight
    ) {
      canvas = createLayerCanvas(outputWidth, outputHeight);
    }
    const layerContext = canvas?.getContext("2d") as Canvas2D | null;
    if (canvas && layerContext) {
      paintStaticLayer(layerContext, layout, frame, sources);
      slot.canvas = canvas;
      slot.cached = signature;
      ctx.drawImage(canvas, 0, 0);
      return;
    }
  }
  slot.last = signature;
  paintStaticLayer(ctx, layout, frame, sources);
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
  ctx.fillStyle = "#000000";
  ctx.fillRect(video.x, video.y, video.width, video.height);
  if (
    sources.display &&
    sources.displayWidth > 0 &&
    sources.displayHeight > 0
  ) {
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

// Captions: white text on a dark rounded plate, as wide as the text, at
// most 88% of the frame. A line too wide for that wraps once more.
const CAPTION_MAX_WIDTH = 0.88;
const CAPTION_MARGIN = 0.06;
const CAPTION_LINE_HEIGHT = 1.25;
const WHITESPACE = /\s+/;
const CAPTION_FONT =
  'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

/** Splits caption text into lines no wider than `maxWidth` (greedy, by word). */
export const wrapCaptionText = (
  text: string,
  maxWidth: number,
  measure: (line: string) => number
): string[] => {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(WHITESPACE).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && measure(candidate) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) {
    lines.push(line);
  }
  return lines;
};

const drawCaption = (
  ctx: Canvas2D,
  layout: FrameLayout,
  settings: CaptionSettings,
  text: string
): void => {
  const { outputWidth: width, outputHeight: height } = layout;
  const shortSide = Math.min(width, height);
  const fontSize = Math.max(8, clamp(settings.size, 0.02, 0.12) * shortSide);
  ctx.save();
  ctx.font = `700 ${fontSize}px ${CAPTION_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const paddingX = fontSize * 0.55;
  const paddingY = fontSize * 0.3;
  const lines = wrapCaptionText(
    text,
    width * CAPTION_MAX_WIDTH - paddingX * 2,
    (line) => ctx.measureText(line).width
  );
  if (lines.length === 0) {
    ctx.restore();
    return;
  }
  const lineHeight = fontSize * CAPTION_LINE_HEIGHT;
  const plateWidth =
    Math.max(...lines.map((line) => ctx.measureText(line).width)) +
    paddingX * 2;
  const plateHeight = lines.length * lineHeight + paddingY * 2;
  const margin = shortSide * CAPTION_MARGIN;
  let top = height - margin - plateHeight;
  if (settings.position === "top") {
    top = margin;
  } else if (settings.position === "middle") {
    top = (height - plateHeight) / 2;
  }
  const plate: Rect = {
    x: (width - plateWidth) / 2,
    y: top,
    width: plateWidth,
    height: plateHeight,
  };
  ctx.fillStyle = "rgba(0, 0, 0, 0.62)";
  roundedRectPath(ctx, plate, fontSize * 0.35);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  for (const [index, line] of lines.entries()) {
    ctx.fillText(line, width / 2, top + paddingY + lineHeight * (index + 0.5));
  }
  ctx.restore();
};

/**
 * Paints one frame. The context is expected to be `layout.outputWidth` by
 * `layout.outputHeight` pixels; for a preview at a smaller size, build the
 * layout for that smaller size (every measure in it scales with the output).
 * `caption` is the caption line showing at this moment, if any; it is drawn
 * only while captions are switched on.
 */
export const drawFrame = (
  ctx: Canvas2D,
  layout: FrameLayout,
  edit: VideoEdit,
  sources: FrameSources,
  state: FrameState,
  caption: string | null = null
): void => {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  drawStaticLayer(ctx, layout, edit.frame, sources);
  drawVideo(ctx, layout, sources, state.view);
  drawCursorLayer(ctx, layout, edit, state);
  drawCamera(ctx, layout, edit.camera, sources, state.view);
  if (caption && edit.captions?.enabled) {
    drawCaption(ctx, layout, edit.captions, caption);
  }
  ctx.restore();
};
