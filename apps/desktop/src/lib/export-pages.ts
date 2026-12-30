// Exports the pages of a design as pictures, SVG files or one PDF.
import { writeFile } from "@tauri-apps/plugin-fs";
import { toast } from "@yusufceng1z/ding-react";
import { messageOf } from "@/lib/error-message";
import { exportPagesToPdf, exportPageToSvg } from "@/lib/export-documents";
import {
  DOCUMENT_FORMATS,
  type ExportFormat,
  getOutputSize,
  IMAGE_FORMATS,
  isImageFormat,
  type PixelRatio,
} from "@/lib/export-options";
import { canvasToBytes, renderPageForExport } from "@/lib/export-render";
import { askTarget, type PageExport } from "@/lib/export-target";
import { type UpscaleChoice, upscaleCanvas } from "@/lib/export-upscale";
import { watermarkCanvas } from "@/lib/watermark";
import type { Layer } from "@/stores/use-editor-store";

export interface StaticExport extends PageExport {
  format: ExportFormat;
  /** The layers of a page that go into the file. */
  layersOf: (pageIndex: number) => Layer[];
  pixelRatio: PixelRatio;
  /** 0 to 1. */
  quality: number;
  transparentBackground: boolean;
  upscale: UpscaleChoice | null;
}

const formatInfoOf = (format: ExportFormat) =>
  [...IMAGE_FORMATS, ...DOCUMENT_FORMATS].find((f) => f.value === format) ??
  IMAGE_FORMATS[0];

async function renderFile(
  job: StaticExport,
  pageIndex: number,
  toastId: string
): Promise<Uint8Array> {
  const { format, sourceSize, transparentBackground, upscale, watermark } = job;
  const layers = job.layersOf(pageIndex);
  if (format === "svg") {
    const svg = await exportPageToSvg({
      layers,
      size: sourceSize,
      outputSize: job.dims,
      transparentBackground,
      watermark,
    });
    return new TextEncoder().encode(svg);
  }
  const isUpscaled = upscale !== null && isImageFormat(format);
  let canvas = await renderPageForExport({
    layers,
    sourceSize,
    outputSize: getOutputSize(job.dims, job.pixelRatio),
    format,
    transparentBackground,
    // The badge goes on the upscaled file, at its final size
    watermark: watermark && !isUpscaled,
  });
  if (isUpscaled) {
    canvas = await upscaleCanvas(canvas, upscale, toastId);
    if (watermark) {
      watermarkCanvas(canvas);
    }
  }
  return canvasToBytes(canvas, formatInfoOf(format).mime, job.quality);
}

/** Returns whether the files were written. */
export async function exportPages(job: StaticExport): Promise<boolean> {
  const { format, name, pageIndices, pages, signal } = job;
  // A PDF holds every chosen page in one file
  const isPdf = format === "pdf";
  const isSingleFile = pageIndices.length === 1 || isPdf;
  let toastId: string | undefined;
  try {
    const pathOf = await askTarget({
      format,
      isSingleFile,
      label: formatInfoOf(format).label,
      name,
      suffix:
        pages.length > 1 && !isPdf ? `_page_${pageIndices[0] + 1}` : undefined,
    });
    if (!pathOf) {
      return false;
    }
    toastId = toast.loading(
      isSingleFile
        ? "Exporting..."
        : `Exporting ${pageIndices.length} pages...`,
      { duration: 0 }
    );

    if (isPdf) {
      const pdf = await exportPagesToPdf({
        pages: pageIndices.map(job.layersOf),
        sourceSize: job.sourceSize,
        outputSize: getOutputSize(job.dims, job.pixelRatio),
        quality: job.quality,
        title: name,
        watermark: job.watermark,
      });
      signal.throwIfAborted();
      await writeFile(pathOf(0), pdf);
      toast.success("PDF exported", { id: toastId });
      return true;
    }

    for (const pageIndex of pageIndices) {
      signal.throwIfAborted();
      if (!isSingleFile) {
        toast.loading(`Exporting slide ${pageIndex + 1}...`, {
          duration: 0,
          id: toastId,
        });
      }
      const bytes = await renderFile(job, pageIndex, toastId);
      signal.throwIfAborted();
      await writeFile(pathOf(pageIndex), bytes);
    }
    toast.success(
      isSingleFile
        ? "Export successful"
        : `Successfully exported ${pageIndices.length} pages`,
      { id: toastId }
    );
    return true;
  } catch (error) {
    if (signal.aborted) {
      if (toastId) {
        toast.dismiss(toastId);
      }
      return false;
    }
    console.error("Export failed:", error);
    toast.error("Export failed", {
      description: messageOf(error),
      id: toastId,
    });
    return false;
  }
}
