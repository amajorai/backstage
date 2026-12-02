/**
 * Konva's buffer canvas for shapes and text, mirrored by the raster exporter.
 *
 * Konva draws a node that has both a fill and a stroke through a buffer canvas
 * when it is translucent or casts a shadow (Shape._useBufferCanvas with
 * perfectDrawEnabled, the default): fill and stroke are drawn into the buffer
 * first, then the buffer is drawn once with the node's opacity and shadow.
 * Drawn straight onto the page instead, a translucent stroke lets the fill
 * show through its inner half, and the stroke casts its own shadow over the
 * fill (outlined text with a drop shadow gets a dark rim inside the letters).
 */
import type { CreateCanvas, ShadowSpec } from "@/lib/image-layer-composite";
import type { ShapeLayer, TextLayer } from "@/stores/use-editor-store";

export const setShadow = (
  ctx: CanvasRenderingContext2D,
  shadow: ShadowSpec
): void => {
  ctx.shadowColor = shadow.color;
  ctx.shadowBlur = shadow.blur;
  ctx.shadowOffsetX = shadow.offsetX;
  ctx.shadowOffsetY = shadow.offsetY;
};

/** Konva's hasFill and hasStroke: an empty colour or width draws nothing. */
export const hasFill = (layer: Pick<ShapeLayer, "fill">): boolean =>
  !!layer.fill;

export const hasStroke = (
  layer: Pick<ShapeLayer, "stroke" | "strokeWidth">
): boolean => layer.strokeWidth > 0 && !!layer.stroke;

/** Whether Konva draws this node through its buffer canvas. */
export const usesKonvaBuffer = (
  layer: ShapeLayer | TextLayer,
  shadow: ShadowSpec | null
): boolean =>
  hasFill(layer) &&
  hasStroke(layer) &&
  (layer.opacity !== 1 || shadow !== null);

/**
 * `draw` runs on a buffer of the output size with the current transform;
 * the buffer is then drawn onto `ctx` with the opacity and the shadow (device
 * pixels), like Konva's drawScene.
 */
export const drawThroughBuffer = (
  ctx: CanvasRenderingContext2D,
  createCanvas: CreateCanvas,
  opacity: number,
  shadow: ShadowSpec | null,
  draw: (buffer: CanvasRenderingContext2D) => void
): void => {
  const buffer = createCanvas(ctx.canvas.width, ctx.canvas.height);
  const bufferCtx = buffer.getContext("2d");
  if (!bufferCtx) {
    return;
  }
  const m = ctx.getTransform();
  bufferCtx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
  draw(bufferCtx);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = opacity;
  if (shadow) {
    setShadow(ctx, shadow);
  }
  ctx.drawImage(buffer, 0, 0);
  ctx.restore();
};
