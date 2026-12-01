/**
 * Document exports of the image editor: a PDF of several pages (each page
 * rendered like the PNG export and embedded as a JPEG image) and an SVG of
 * one page (lib/svg-export.ts). No dependency: lib/pdf-writer.ts writes the PDF.
 */
import type { Size } from "@/lib/export-options";
import {
  canvasToBytes,
  type RenderPageOptions,
  renderPageForExport,
} from "@/lib/export-render";
import { buildPdf, type PdfPage, PT_PER_CSS_PX } from "@/lib/pdf-writer";
import type { Layer } from "@/stores/use-editor-store";

export interface PdfExportOptions {
  /** Layers of every page to include, in order. */
  pages: Layer[][];
  sourceSize: Size;
  /** Pixel size of each page image (resolution times pixel ratio). */
  outputSize: Size;
  /** JPEG quality 0..1. */
  quality: number;
  title?: string;
  createCanvas?: RenderPageOptions["createCanvas"];
  renderOptions?: RenderPageOptions["renderOptions"];
  /** Encode a page canvas as JPEG (tests inject this). */
  encodeJpeg?: (
    canvas: HTMLCanvasElement,
    quality: number
  ) => Promise<Uint8Array>;
  /** Called before each page renders (0-based), for progress toasts. */
  onPage?: (index: number) => void;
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
  for (const [index, layers] of options.pages.entries()) {
    options.onPage?.(index);
    const canvas = await renderPageForExport({
      layers,
      sourceSize: options.sourceSize,
      outputSize: options.outputSize,
      format: "pdf",
      transparentBackground: false,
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
