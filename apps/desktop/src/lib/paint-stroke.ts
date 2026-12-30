// Brush and eraser strokes: they go into the layer's picture at its own size,
// not into a picture the size it has on the canvas.
import type { Size } from "@/lib/export-options";
import {
  getLayerBitmapMapping,
  type LayerBitmapMapping,
} from "@/lib/image-layer-mapping";
import type { DrawLayer, ImageLayer } from "@/stores/use-editor-store";

export interface Point {
  x: number;
  y: number;
}

/** What is painted on, and where it is on the canvas. */
export interface PaintSurface {
  canvas: HTMLCanvasElement;
  flipH: boolean;
  flipV: boolean;
  height: number;
  /** Null: the strokes become a new layer. */
  layerId: string | null;
  mapping: LayerBitmapMapping;
  rotation: number;
  scaleX: number;
  scaleY: number;
  width: number;
  x: number;
  y: number;
}

function canvasOf({ height, width }: Size): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function newSurface(size: Size): PaintSurface {
  return {
    canvas: canvasOf(size),
    flipH: false,
    flipV: false,
    height: size.height,
    layerId: null,
    mapping: { kx: 1, ky: 1, originX: 0, originY: 0 },
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    width: size.width,
    x: 0,
    y: 0,
  };
}

export function layerSurface(
  layer: DrawLayer | ImageLayer,
  img: HTMLImageElement
): PaintSurface {
  const { naturalHeight, naturalWidth } = img;
  const canvas = canvasOf({ height: naturalHeight, width: naturalWidth });
  canvas.getContext("2d")?.drawImage(img, 0, 0);
  const isImage = layer.type === "image";
  return {
    canvas,
    flipH: isImage && Boolean(layer.flipHorizontal),
    flipV: isImage && Boolean(layer.flipVertical),
    height: layer.height,
    layerId: layer.id,
    mapping: getLayerBitmapMapping(layer, naturalWidth, naturalHeight),
    rotation: layer.rotation,
    scaleX: layer.scaleX,
    scaleY: layer.scaleY,
    width: layer.width,
    x: layer.x,
    y: layer.y,
  };
}

/** A point on the canvas in a layer's own units, before scale and rotation. */
export function layerPoint(
  point: Point,
  {
    rotation,
    scaleX,
    scaleY,
    x,
    y,
  }: Pick<PaintSurface, "rotation" | "scaleX" | "scaleY" | "x" | "y">
): Point {
  const angle = (-rotation * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = point.x - x;
  const dy = point.y - y;
  return {
    x: (dx * cos - dy * sin) / scaleX,
    y: (dx * sin + dy * cos) / scaleY,
  };
}

/** The pixel of the surface under a point on the canvas. */
export function surfacePoint(
  point: Point,
  surface: Omit<PaintSurface, "canvas">
): Point {
  const { x, y } = layerPoint(point, surface);
  const { kx, ky, originX, originY } = surface.mapping;
  return {
    x: originX + (surface.flipH ? surface.width - x : x) * kx,
    y: originY + (surface.flipV ? surface.height - y : y) * ky,
  };
}

/** Half the brush, in pixels of the surface. */
export function surfaceRadius(
  brushSize: number,
  { mapping, scaleX, scaleY }: Omit<PaintSurface, "canvas">
): number {
  const layerScale = Math.sqrt(Math.abs(scaleX * scaleY));
  const pixelScale = Math.sqrt(Math.abs(mapping.kx * mapping.ky));
  return Math.max(1, (brushSize / 2 / layerScale) * pixelScale);
}

export interface Stroke {
  color: string;
  /** Null: a single dot. */
  from: Point | null;
  isEraser: boolean;
  opacity: number;
  radius: number;
  to: Point;
}

export function drawStroke(
  ctx: CanvasRenderingContext2D,
  { color, from, isEraser, opacity, radius, to }: Stroke
): void {
  const paint = isEraser ? "rgba(0,0,0,1)" : color;
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.globalCompositeOperation = isEraser ? "destination-out" : "source-over";
  ctx.beginPath();
  if (from) {
    ctx.strokeStyle = paint;
    ctx.lineWidth = radius * 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  } else {
    ctx.fillStyle = paint;
    ctx.arc(to.x, to.y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
