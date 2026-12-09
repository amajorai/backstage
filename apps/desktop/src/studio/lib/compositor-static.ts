// The static layer of a frame: the background and the video's drop shadow.
// They do not change from one frame to the next, and a blurred image or a
// large shadow blur costs far more than everything else in the frame, so they
// are painted once into a canvas of their own and copied from there. The copy
// is 1:1 and opaque, so a frame with the cache is the same pixels as a frame
// without it.

import { roundedRectPath } from "@/studio/lib/canvas-path";
import type {
  Canvas2D,
  FrameLayout,
  FrameSources,
  Rect,
} from "@/studio/lib/compositor-types";
import { clamp } from "@/studio/lib/math";
import type { BackgroundStyle, FrameStyle } from "@/studio/types";

/** Draws `source` so it covers `target`, cropping what does not fit. */
export const drawCover = (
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
export const drawStaticLayer = (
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
