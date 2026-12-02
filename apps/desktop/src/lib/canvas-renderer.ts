import {
  drawThroughBuffer,
  hasFill,
  hasStroke,
  setShadow,
  usesKonvaBuffer,
} from "@/lib/canvas-node-buffer";
import {
  type ExportLayerOptions,
  fontLoadStrings,
  getExportLayers,
  konvaFontString,
} from "@/lib/export-layers";
import {
  type CompositeLayer,
  type CreateCanvas,
  canvasCompositeDensity,
  composeImageLayer,
  getImageShadow,
  toDeviceShadow,
} from "@/lib/image-layer-composite";
import { regularPolygonPoints, starShapePoints } from "@/lib/layer-geometry";
import { applySvgColorMap } from "@/lib/svg-color-map";
import {
  layoutText,
  type MeasureText,
  type TextBackground,
  type TextLayout,
} from "@/lib/text-layout";
import type {
  AnimatedImageLayer,
  DrawLayer,
  ImageLayer,
  Layer,
  ShapeLayer,
  TextLayer,
} from "@/stores/use-editor-store";

export interface RenderLayersOptions extends ExportLayerOptions {
  /** Decode an image URL; null when it fails. Defaults to an HTMLImageElement. */
  loadImage?: (src: string) => Promise<CanvasImageSource | null>;
  /** Scratch canvas factory for image compositing. Defaults to the DOM. */
  createCanvas?: CreateCanvas;
  /** Load fonts (CSS font strings) before any text is measured (B36). */
  loadFonts?: (fonts: string[]) => Promise<void>;
}

type BitmapLayer = ImageLayer | DrawLayer | AnimatedImageLayer;

export const isBitmapLayer = (layer: Layer): layer is BitmapLayer =>
  layer.type === "image" ||
  layer.type === "draw" ||
  layer.type === "animated-image";

/** Longest wait for the fonts before exporting with what is there. */
const FONT_LOAD_TIMEOUT_MS = 3000;

export const defaultLoadImage = (
  src: string
): Promise<HTMLImageElement | null> =>
  new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

export const defaultCreateCanvas: CreateCanvas = (width, height) => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

/** document.fonts.load for every font, giving up after FONT_LOAD_TIMEOUT_MS. */
export const defaultLoadFonts = async (fonts: string[]): Promise<void> => {
  if (typeof document === "undefined" || !document.fonts) {
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, FONT_LOAD_TIMEOUT_MS);
  });
  const loads = Promise.all(
    fonts.map((font) => document.fonts.load(font).catch(() => []))
  );
  await Promise.race([loads, timeout]);
  clearTimeout(timer);
};

/** Pixel size of a decoded image or canvas (0 when unknown). */
export const sourceSize = (
  source: CanvasImageSource
): { width: number; height: number } => {
  const sized = source as {
    naturalWidth?: number;
    naturalHeight?: number;
    width?: unknown;
    height?: unknown;
  };
  if (typeof sized.naturalWidth === "number" && sized.naturalWidth > 0) {
    return { width: sized.naturalWidth, height: sized.naturalHeight ?? 0 };
  }
  return {
    width: typeof sized.width === "number" ? sized.width : 0,
    height: typeof sized.height === "number" ? sized.height : 0,
  };
};

/** The SVG with its colour map applied, as a data URL (as on canvas). */
export const svgDataUrl = (
  svgString: string,
  colorMap: Record<string, string>
): string =>
  `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(applySvgColorMap(svgString, colorMap))))}`;

/** The URL a bitmap layer draws (an animated layer's current frame). */
export const bitmapLayerSource = (layer: BitmapLayer): string | undefined =>
  layer.type === "animated-image"
    ? layer.frames[layer.currentFrame ?? 0]
    : layer.dataUrl;

/** The compositing fields of a bitmap layer (only image layers flip and fit). */
export const toCompositeLayer = (layer: BitmapLayer): CompositeLayer =>
  layer.type === "image"
    ? layer
    : {
        width: layer.width,
        height: layer.height,
        adjustments: layer.adjustments,
        cornerRadius:
          layer.type === "animated-image" ? layer.cornerRadius : undefined,
      };

/** Device pixels per layer unit of the context's current transform. */
const contextScale = (
  ctx: CanvasRenderingContext2D
): { sx: number; sy: number } => {
  const m = ctx.getTransform();
  return { sx: Math.hypot(m.a, m.b) || 1, sy: Math.hypot(m.c, m.d) || 1 };
};

const strokeIfSet = (
  ctx: CanvasRenderingContext2D,
  layer: Pick<ShapeLayer, "stroke" | "strokeWidth">
): void => {
  // No stroke for an empty colour, like Konva (an invalid strokeStyle would
  // keep the previous colour) (B33)
  if (hasStroke(layer)) {
    ctx.strokeStyle = layer.stroke;
    ctx.lineWidth = layer.strokeWidth;
    ctx.stroke();
  }
};

const drawShape = (ctx: CanvasRenderingContext2D, layer: ShapeLayer): void => {
  ctx.beginPath();
  if (layer.shapeType === "rect") {
    // One path for fill and stroke so a rounded rect gets a rounded border
    if (layer.cornerRadius) {
      ctx.roundRect(0, 0, layer.width, layer.height, layer.cornerRadius);
    } else {
      ctx.rect(0, 0, layer.width, layer.height);
    }
  } else if (layer.shapeType === "ellipse") {
    // Konva's Ellipse is centred on the layer's x/y (B30)
    ctx.ellipse(0, 0, layer.width / 2, layer.height / 2, 0, 0, Math.PI * 2);
  } else {
    // Konva RegularPolygon / Star: centred on x/y, radius = min(w, h) / 2
    const outer = Math.min(layer.width, layer.height) / 2;
    const points =
      layer.shapeType === "polygon"
        ? regularPolygonPoints(outer, layer.sides ?? 6)
        : starShapePoints(
            outer,
            outer * (layer.innerRadiusRatio ?? 0.5),
            layer.starPoints ?? 5
          );
    if (points.length < 3) {
      return;
    }
    ctx.moveTo(points[0].x, points[0].y);
    for (const p of points.slice(1)) {
      ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
  }
  // An empty fill draws nothing on canvas; as a fillStyle it would be ignored
  // and the previous layer's colour used
  if (hasFill(layer)) {
    ctx.fillStyle = layer.fill;
    ctx.fill();
  }
  strokeIfSet(ctx, layer);
};

/** measureText of a context whose font is already set, as layoutText wants it. */
export const canvasMeasure =
  (ctx: CanvasRenderingContext2D): MeasureText =>
  (text) => {
    const m = ctx.measureText(text);
    return {
      width: m.width,
      ascent: m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent ?? 0,
      descent: m.fontBoundingBoxDescent ?? m.actualBoundingBoxDescent ?? 0,
    };
  };

/** Font, alignment, baseline and letter spacing of a text layer, as Konva sets them. */
export const applyTextFont = (
  ctx: CanvasRenderingContext2D,
  layer: TextLayer
): void => {
  ctx.font = konvaFontString(layer);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = layer.align ?? "left";
  if ("letterSpacing" in ctx) {
    (
      ctx as CanvasRenderingContext2D & { letterSpacing: string }
    ).letterSpacing = `${layer.letterSpacing ?? 0}px`;
  }
};

const drawTextBackground = (
  ctx: CanvasRenderingContext2D,
  bg: TextBackground
): void => {
  ctx.fillStyle = bg.color;
  ctx.beginPath();
  if (bg.radius > 0) {
    ctx.roundRect(bg.x, bg.y, bg.width, bg.height, bg.radius);
  } else {
    ctx.rect(bg.x, bg.y, bg.width, bg.height);
  }
  ctx.fill();
};

/** The glyphs with their decorations and outline, without the background. */
const drawTextGlyphs = (
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  layout: TextLayout
): void => {
  applyTextFont(ctx, layer);
  if (hasFill(layer)) {
    ctx.fillStyle = layer.fill;
    for (const line of layout.lines) {
      ctx.fillText(line.text, layout.anchorX, line.baseline);
      const decoration = layer.textDecoration ?? "";
      const offsets: number[] = [];
      if (decoration.includes("underline")) {
        offsets.push(layout.decorationOffset);
      }
      if (decoration.includes("line-through")) {
        offsets.push(-layout.decorationOffset);
      }
      for (const offset of offsets) {
        ctx.strokeStyle = layer.fill;
        ctx.lineWidth = layout.decorationWidth;
        ctx.beginPath();
        ctx.moveTo(line.left, line.baseline + offset);
        ctx.lineTo(line.left + Math.round(line.width), line.baseline + offset);
        ctx.stroke();
      }
    }
  }
  if (hasStroke(layer)) {
    ctx.strokeStyle = layer.stroke;
    ctx.lineWidth = layer.strokeWidth;
    for (const line of layout.lines) {
      ctx.strokeText(line.text, layout.anchorX, line.baseline);
    }
  }
};

const drawText = (
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  base: { sx: number; sy: number },
  createCanvas: CreateCanvas
): void => {
  applyTextFont(ctx, layer);
  const layout = layoutText(layer, canvasMeasure(ctx));
  // Its own node on canvas: no shadow
  if (layout.background) {
    drawTextBackground(ctx, layout.background);
  }

  // Glow overrides shadow; a hard shadow (offset, blur 0) shows too (B34).
  // Konva scales shadows to the output resolution, so do the same.
  const spec = getImageShadow(layer);
  const shadow = spec ? toDeviceShadow(spec, base.sx, base.sy) : null;
  if (usesKonvaBuffer(layer, spec)) {
    drawThroughBuffer(ctx, createCanvas, layer.opacity, shadow, (buffer) =>
      drawTextGlyphs(buffer, layer, layout)
    );
    return;
  }
  if (shadow) {
    setShadow(ctx, shadow);
  }
  drawTextGlyphs(ctx, layer, layout);
};

/**
 * Bake a bitmap layer like the canvas does (flip, fill mode, adjustments,
 * rounded corners) at the output resolution (B32, B35), then draw it with the
 * image shadow or glow, which follows the visible pixels (B40).
 */
const drawBitmap = (
  ctx: CanvasRenderingContext2D,
  layer: BitmapLayer,
  bitmap: CanvasImageSource,
  base: { sx: number; sy: number },
  createCanvas: CreateCanvas
): void => {
  const scaleX = base.sx * (layer.scaleX || 1);
  const scaleY = base.sy * (layer.scaleY || 1);
  const size = sourceSize(bitmap);
  const compositeLayer = toCompositeLayer(layer);
  // Process at the density the canvas uses (the bitmap's own, capped), or the
  // output's when that is finer, so sharpen and blur act on the same pixels
  const density =
    size.width > 0 && size.height > 0
      ? Math.max(
          Math.abs(scaleX),
          Math.abs(scaleY),
          canvasCompositeDensity(compositeLayer, size.width, size.height)
        )
      : 1;
  const composite =
    size.width > 0 && size.height > 0 && layer.width > 0 && layer.height > 0
      ? composeImageLayer(
          bitmap,
          size.width,
          size.height,
          compositeLayer,
          density,
          createCanvas
        )
      : null;
  const shadow = layer.type === "image" ? getImageShadow(layer) : null;
  if (shadow) {
    setShadow(ctx, toDeviceShadow(shadow, scaleX, scaleY));
  }
  ctx.drawImage(composite ?? bitmap, 0, 0, layer.width, layer.height);
};

const loadLayerBitmap = (
  layer: Layer,
  loadImage: (src: string) => Promise<CanvasImageSource | null>
): Promise<CanvasImageSource | null> | null => {
  if (isBitmapLayer(layer)) {
    const src = bitmapLayerSource(layer);
    return src ? loadImage(src) : Promise.resolve(null);
  }
  if (layer.type === "svg") {
    return loadImage(svgDataUrl(layer.svgString, layer.colorMap));
  }
  return null;
};

/** One layer at its position, rotation, scale and opacity. */
const drawLayer = (
  ctx: CanvasRenderingContext2D,
  layer: Layer,
  bitmap: CanvasImageSource | null,
  base: { sx: number; sy: number },
  createCanvas: CreateCanvas
): void => {
  ctx.save();
  // Konva draws text without scaleX/scaleY (the transformer folds scale into
  // width and font size), so skip it there
  ctx.translate(layer.x, layer.y);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  if (layer.type !== "text") {
    ctx.scale(layer.scaleX || 1, layer.scaleY || 1);
  }
  ctx.globalAlpha = layer.opacity;
  if (layer.type === "shape") {
    if (usesKonvaBuffer(layer, null)) {
      drawThroughBuffer(ctx, createCanvas, layer.opacity, null, (buffer) =>
        drawShape(buffer, layer)
      );
    } else {
      drawShape(ctx, layer);
    }
  } else if (layer.type === "text") {
    drawText(ctx, layer, base, createCanvas);
  } else if (bitmap && layer.type === "svg") {
    ctx.drawImage(bitmap, 0, 0, layer.width, layer.height);
  } else if (bitmap && isBitmapLayer(layer)) {
    drawBitmap(ctx, layer, bitmap, base, createCanvas);
  }
  ctx.restore();
};

/**
 * Draw a page's layers into the canvas exactly as the editor canvas
 * (layer-renderers.tsx) shows them. The caller may scale the context first
 * for another output size; shadows and image detail follow that scale.
 */
export async function renderLayersToCanvas(
  layers: Layer[],
  width: number,
  height: number,
  canvas: HTMLCanvasElement,
  options: RenderLayersOptions = {}
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }
  const loadImage = options.loadImage ?? defaultLoadImage;
  const createCanvas = options.createCanvas ?? defaultCreateCanvas;
  const loadFonts = options.loadFonts ?? defaultLoadFonts;

  ctx.clearRect(0, 0, width, height);

  // Visible layers only, children of hidden groups skipped (B36), the
  // Background rect left out for a transparent background (B38)
  const exportLayers = getExportLayers(layers, options);

  // Text measured before its font is loaded falls back to another font and
  // wraps differently (B36)
  const fonts = fontLoadStrings(exportLayers);
  if (fonts.length > 0) {
    await loadFonts(fonts);
  }

  const base = contextScale(ctx);

  for (const layer of exportLayers) {
    // Decode before touching the context so a failed image leaves no state
    const pending = loadLayerBitmap(layer, loadImage);
    const bitmap = pending ? await pending : null;
    if (pending && !bitmap) {
      continue;
    }

    drawLayer(ctx, layer, bitmap, base, createCanvas);
  }
}
