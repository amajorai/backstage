/**
 * Document exports of the image editor: a PDF of several pages (each page
 * rendered like the PNG export and embedded as a JPEG image) and an SVG of
 * one page (lib/svg-export.ts). No dependency: lib/pdf-writer.ts writes the PDF.
 */
import {
  applyTextFont,
  bitmapLayerSource,
  canvasMeasure,
  defaultCreateCanvas,
  defaultLoadFonts,
  defaultLoadImage,
  isBitmapLayer,
  sourceSize,
  svgDataUrl,
  toCompositeLayer,
} from "@/lib/canvas-renderer";
import { fontLoadStrings, getExportLayers } from "@/lib/export-layers";
import type { Size } from "@/lib/export-options";
import {
  canvasToBytes,
  type RenderPageOptions,
  renderPageForExport,
} from "@/lib/export-render";
import { hasAdjustments } from "@/lib/image-adjustments";
import {
  type CompositeLayer,
  type CreateCanvas,
  canvasCompositeDensity,
  composeImageLayer,
  hasCornerRadius,
} from "@/lib/image-layer-composite";
import { buildPdf, type PdfPage, PT_PER_CSS_PX } from "@/lib/pdf-writer";
import { buildSvg } from "@/lib/svg-export";
import type { MeasureText } from "@/lib/text-layout";
import { watermarkSvg } from "@/lib/watermark";
import type { Layer, TextLayer } from "@/stores/use-editor-store";

export interface PdfExportOptions {
  /** Layers of every page to include, in order. */
  pages: Layer[][];
  sourceSize: Size;
  /** Pixel size of each page image (resolution times pixel ratio). */
  outputSize: Size;
  /** JPEG quality 0..1. */
  quality: number;
  title?: string;
  /** Draw the free-version badge on every page. */
  watermark?: boolean;
  createCanvas?: RenderPageOptions["createCanvas"];
  renderOptions?: RenderPageOptions["renderOptions"];
  /** Encode a page canvas as JPEG (tests inject this). */
  encodeJpeg?: (
    canvas: HTMLCanvasElement,
    quality: number
  ) => Promise<Uint8Array>;
}

const defaultEncodeJpeg = (
  canvas: HTMLCanvasElement,
  quality: number
): Promise<Uint8Array> => canvasToBytes(canvas, "image/jpeg", quality);

/** One PDF with a page per entry of `pages`, each the design's size in points. */
export const exportPagesToPdf = async (
  options: PdfExportOptions
): Promise<Uint8Array> => {
  const encode = options.encodeJpeg ?? defaultEncodeJpeg;
  const pdfPages: PdfPage[] = [];
  for (const layers of options.pages) {
    const canvas = await renderPageForExport({
      layers,
      sourceSize: options.sourceSize,
      outputSize: options.outputSize,
      format: "pdf",
      transparentBackground: false,
      watermark: options.watermark,
      createCanvas: options.createCanvas,
      renderOptions: options.renderOptions,
    });
    pdfPages.push({
      widthPt: options.sourceSize.width * PT_PER_CSS_PX,
      heightPt: options.sourceSize.height * PT_PER_CSS_PX,
      imageWidth: canvas.width,
      imageHeight: canvas.height,
      jpeg: await encode(canvas, options.quality),
    });
  }
  return buildPdf(pdfPages, { title: options.title });
};

export interface SvgExportOptions {
  layers: Layer[];
  /** Page size in layer units (the view box). */
  size: Size;
  /** Width and height written on the document (the chosen resolution). */
  outputSize?: Size;
  transparentBackground: boolean;
  /** Add the free-version badge as the topmost element. */
  watermark?: boolean;
  loadImage?: (src: string) => Promise<CanvasImageSource | null>;
  createCanvas?: CreateCanvas;
  loadFonts?: (fonts: string[]) => Promise<void>;
}

/** The canvas shows this bitmap changed, so the SVG embeds the composite. */
export const needsBakedBitmap = (layer: CompositeLayer): boolean =>
  hasAdjustments(layer.adjustments) ||
  hasCornerRadius(layer.cornerRadius) ||
  !!layer.flipHorizontal ||
  !!layer.flipVertical ||
  (layer.fillMode ?? "stretch") !== "stretch";

/**
 * SVG 1.1 viewers must read PNG and JPEG only (WebP, GIF, AVIF or a blob URL
 * may show as an empty box), so any other source is embedded as a PNG.
 */
export const isPortableImageHref = (src: string): boolean =>
  /^data:image\/(png|jpeg|jpg)[;,]/i.test(src);

/** href per bitmap and svg layer: the source, or the composite as a PNG. */
const resolveBitmaps = async (
  layers: Layer[],
  loadImage: (src: string) => Promise<CanvasImageSource | null>,
  createCanvas: CreateCanvas
): Promise<Map<string, string>> => {
  const hrefs = new Map<string, string>();
  for (const layer of layers) {
    if (layer.type === "svg") {
      hrefs.set(layer.id, svgDataUrl(layer.svgString, layer.colorMap));
      continue;
    }
    if (!isBitmapLayer(layer)) {
      continue;
    }
    const src = bitmapLayerSource(layer);
    const composite = toCompositeLayer(layer);
    if (!src) {
      continue;
    }
    if (!needsBakedBitmap(composite) && isPortableImageHref(src)) {
      hrefs.set(layer.id, src);
      continue;
    }
    const bitmap = await loadImage(src);
    const natural = bitmap ? sourceSize(bitmap) : { width: 0, height: 0 };
    if (!(bitmap && natural.width > 0 && natural.height > 0)) {
      continue;
    }
    // Full source resolution, no on-canvas size cap
    const density = canvasCompositeDensity(
      composite,
      natural.width,
      natural.height,
      Number.POSITIVE_INFINITY
    );
    const baked = composeImageLayer(
      bitmap,
      natural.width,
      natural.height,
      composite,
      density,
      createCanvas
    );
    hrefs.set(layer.id, baked ? baked.toDataURL("image/png") : src);
  }
  return hrefs;
};

/** One page as an SVG document (UTF-8 text). */
export const exportPageToSvg = async (
  options: SvgExportOptions
): Promise<string> => {
  const createCanvas = options.createCanvas ?? defaultCreateCanvas;
  const layers = getExportLayers(options.layers, options);
  const fonts = fontLoadStrings(layers);
  if (fonts.length > 0) {
    await (options.loadFonts ?? defaultLoadFonts)(fonts);
  }
  const bitmaps = await resolveBitmaps(
    layers,
    options.loadImage ?? defaultLoadImage,
    createCanvas
  );
  const ctx = createCanvas(1, 1).getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D is not available to measure text");
  }
  const measureText = (layer: TextLayer): MeasureText => {
    const measure = canvasMeasure(ctx);
    return (text) => {
      applyTextFont(ctx, layer);
      return measure(text);
    };
  };
  const svg = buildSvg(layers, options.size.width, options.size.height, {
    transparentBackground: options.transparentBackground,
    measureText,
    bitmaps,
    outputSize: options.outputSize,
  });
  return options.watermark
    ? watermarkSvg(svg, options.size.width, options.size.height)
    : svg;
};
