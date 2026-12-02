/**
 * Image layer compositing shared by the canvas (layer-renderers.tsx) and the
 * exporter (canvas-renderer.ts), so both draw the same pixels (B35, B40).
 *
 * composeImageLayer bakes, into one bitmap of the layer box: the flip, the
 * fill mode (stretch / fill / fit), the adjustments (lib/image-adjustments.ts)
 * and the rounded corners. The result is then drawn with the layer's shadow or
 * glow, which therefore follows the visible (clipped, transparent) pixels.
 *
 * Shadows follow Konva's rules (Context._applyShadow): canvas shadows live in
 * device pixels, so blur is scaled by min(|scaleX|, |scaleY|) and the offset by
 * the signed scale of the node, while rotation does not turn the offset.
 */
import { applyAdjustments, hasAdjustments } from "@/lib/image-adjustments";
import { getLayerBitmapMapping } from "@/lib/image-layer-mapping";
import type { LayerAdjustments } from "@/stores/use-editor-store";

export type CornerRadius = number | [number, number, number, number];
export type FillMode = "fit" | "fill" | "stretch";

/** The fields of image, animated-image and draw layers compositing reads. */
export interface CompositeLayer {
  width: number;
  height: number;
  cornerRadius?: CornerRadius;
  adjustments?: LayerAdjustments;
  flipHorizontal?: boolean;
  flipVertical?: boolean;
  fillMode?: FillMode;
}

/** The shadow and glow fields of an image layer. */
export interface ShadowFields {
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  glowColor?: string;
  glowSize?: number;
}

export interface ShadowSpec {
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
}

/** Source rect (bitmap pixels) and destination rect (layer units). */
export interface ImageDrawRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export type CreateCanvas = (width: number, height: number) => HTMLCanvasElement;

/** Longest side of the bitmap the canvas composites (keeps sliders smooth). */
export const CANVAS_COMPOSITE_MAX_SIDE = 2048;

export const hasCornerRadius = (radius: CornerRadius | undefined): boolean =>
  typeof radius === "number"
    ? radius > 0
    : Array.isArray(radius) && radius.some((r) => r > 0);

/** Rounded rect path with per-corner radii [tl, tr, br, bl] (Konva order). */
export const roundedRectPath = (
  ctx: {
    beginPath(): void;
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void;
    closePath(): void;
  },
  width: number,
  height: number,
  cornerRadius: CornerRadius
): void => {
  const [tl, tr, br, bl] = Array.isArray(cornerRadius)
    ? cornerRadius
    : [cornerRadius, cornerRadius, cornerRadius, cornerRadius];
  ctx.beginPath();
  ctx.moveTo(tl, 0);
  ctx.lineTo(width - tr, 0);
  ctx.arcTo(width, 0, width, tr, tr);
  ctx.lineTo(width, height - br);
  ctx.arcTo(width, height, width - br, height, br);
  ctx.lineTo(bl, height);
  ctx.arcTo(0, height, 0, height - bl, bl);
  ctx.lineTo(0, tl);
  ctx.arcTo(0, 0, tl, 0, tl);
  ctx.closePath();
};

/**
 * Where the bitmap lands in the layer box for its fill mode: "fill" crops the
 * bitmap to the box aspect (centred), "fit" letterboxes the whole bitmap,
 * "stretch" fills the box. Derived from the shared layer-to-bitmap mapping.
 */
export const getImageDrawRect = (
  layer: Pick<CompositeLayer, "width" | "height" | "fillMode">,
  naturalWidth: number,
  naturalHeight: number
): ImageDrawRect => {
  const full: ImageDrawRect = {
    sx: 0,
    sy: 0,
    sw: naturalWidth,
    sh: naturalHeight,
    dx: 0,
    dy: 0,
    dw: layer.width,
    dh: layer.height,
  };
  const mode = layer.fillMode ?? "stretch";
  if (
    mode === "stretch" ||
    !(naturalWidth > 0 && naturalHeight > 0) ||
    !(layer.width > 0 && layer.height > 0)
  ) {
    return full;
  }
  // bitmap = origin + local * k (lib/image-layer-mapping.ts)
  const m = getLayerBitmapMapping(layer, naturalWidth, naturalHeight);
  if (mode === "fill") {
    return {
      ...full,
      sx: m.originX,
      sy: m.originY,
      sw: layer.width * m.kx,
      sh: layer.height * m.ky,
    };
  }
  return {
    ...full,
    dx: (0 - m.originX) / m.kx,
    dy: (0 - m.originY) / m.ky,
    dw: naturalWidth / m.kx,
    dh: naturalHeight / m.ky,
  };
};

/** Shadow of an image layer as the canvas shows it; glow overrides shadow. */
export const getImageShadow = (layer: ShadowFields): ShadowSpec | null => {
  const glow = (layer.glowSize ?? 0) > 0 && !!layer.glowColor;
  const color = glow ? (layer.glowColor ?? "") : (layer.shadowColor ?? "");
  const blur = glow ? (layer.glowSize ?? 0) : (layer.shadowBlur ?? 0);
  const offsetX = glow ? 0 : (layer.shadowOffsetX ?? 0);
  const offsetY = glow ? 0 : (layer.shadowOffsetY ?? 0);
  if (!color || (blur <= 0 && offsetX === 0 && offsetY === 0)) {
    return null;
  }
  return { color, blur, offsetX, offsetY };
};

/**
 * Canvas 2D shadow values for a node whose absolute scale is (scaleX, scaleY)
 * device pixels per layer unit, exactly as Konva's Context._applyShadow.
 */
export const toDeviceShadow = (
  shadow: ShadowSpec,
  scaleX: number,
  scaleY: number
): ShadowSpec => ({
  color: shadow.color,
  blur: shadow.blur * Math.min(Math.abs(scaleX), Math.abs(scaleY)),
  offsetX: shadow.offsetX * scaleX,
  offsetY: shadow.offsetY * scaleY,
});

export const imageLayerNeedsComposite = (
  layer: CompositeLayer & ShadowFields
): boolean =>
  hasAdjustments(layer.adjustments) ||
  hasCornerRadius(layer.cornerRadius) ||
  getImageShadow(layer) !== null;

/**
 * Pixels per layer unit for the on-canvas composite: the bitmap's own
 * resolution (never below 1), capped so the longest side stays under maxSide.
 */
export const canvasCompositeDensity = (
  layer: Pick<CompositeLayer, "width" | "height" | "fillMode">,
  naturalWidth: number,
  naturalHeight: number,
  maxSide = CANVAS_COMPOSITE_MAX_SIDE
): number => {
  const rect = getImageDrawRect(layer, naturalWidth, naturalHeight);
  const native = Math.max(
    rect.dw > 0 ? rect.sw / rect.dw : 1,
    rect.dh > 0 ? rect.sh / rect.dh : 1,
    1
  );
  const longest = Math.max(layer.width, layer.height);
  return longest > 0 ? Math.min(native, maxSide / longest) : 1;
};

const applyFlip = (
  ctx: CanvasRenderingContext2D,
  layer: CompositeLayer,
  width: number,
  height: number
): void => {
  if (layer.flipHorizontal || layer.flipVertical) {
    ctx.translate(
      layer.flipHorizontal ? width : 0,
      layer.flipVertical ? height : 0
    );
    ctx.scale(layer.flipHorizontal ? -1 : 1, layer.flipVertical ? -1 : 1);
  }
};

/**
 * Bake one image-like layer into a bitmap of round(width * density) by
 * round(height * density) pixels: flip, fill mode, adjustments, then the
 * rounded-corner mask (in flipped space, as the canvas clips inside its flip
 * group). Returns null when no 2D context is available.
 */
export const composeImageLayer = (
  source: CanvasImageSource,
  naturalWidth: number,
  naturalHeight: number,
  layer: CompositeLayer,
  density: number,
  createCanvas: CreateCanvas
): HTMLCanvasElement | null => {
  const width = Math.max(1, Math.round(layer.width * density));
  const height = Math.max(1, Math.round(layer.height * density));
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return null;
  }
  const kx = width / layer.width;
  const ky = height / layer.height;
  const rect = getImageDrawRect(layer, naturalWidth, naturalHeight);

  ctx.save();
  applyFlip(ctx, layer, width, height);
  ctx.drawImage(
    source,
    rect.sx,
    rect.sy,
    rect.sw,
    rect.sh,
    rect.dx * kx,
    rect.dy * ky,
    rect.dw * kx,
    rect.dh * ky
  );
  ctx.restore();

  if (hasAdjustments(layer.adjustments)) {
    // Only the drawn area (fit mode leaves transparent bars), mirrored by the flip
    let x0 = Math.round(rect.dx * kx);
    let y0 = Math.round(rect.dy * ky);
    const w = Math.max(1, Math.round(rect.dw * kx));
    const h = Math.max(1, Math.round(rect.dh * ky));
    if (layer.flipHorizontal) {
      x0 = width - x0 - w;
    }
    if (layer.flipVertical) {
      y0 = height - y0 - h;
    }
    const pixels = ctx.getImageData(x0, y0, w, h);
    applyAdjustments(pixels, layer.adjustments, (kx + ky) / 2);
    ctx.putImageData(pixels, x0, y0);
  }

  if (layer.cornerRadius !== undefined && hasCornerRadius(layer.cornerRadius)) {
    ctx.save();
    applyFlip(ctx, layer, width, height);
    ctx.scale(kx, ky);
    ctx.globalCompositeOperation = "destination-in";
    ctx.fillStyle = "#000000";
    roundedRectPath(ctx, layer.width, layer.height, layer.cornerRadius);
    ctx.fill();
    ctx.restore();
  }
  return canvas;
};
