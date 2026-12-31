// Exports several images of the gallery into one folder.
import { toast } from "@yusufceng1z/ding-react";
import { messageOf } from "@/lib/error-message";
import { createStemPicker, pageFileName } from "@/lib/export-file-name";
import {
  type ExportFormat,
  getOutputSize,
  IMAGE_FORMATS,
  type PixelRatio,
  type Size,
} from "@/lib/export-options";
import { canvasToBytes, renderPageForExport } from "@/lib/export-render";
import { readSaved, type SourcePage } from "@/lib/export-source";
import { areFree, writeNewFile } from "@/lib/export-target";
import { pickFolder } from "@/lib/pick-folder";
import { watermarkCanvas } from "@/lib/watermark";
import type { ThumbnailItem } from "@/stores/use-gallery-store";

export interface ThumbnailsExport {
  /** The chosen resolution, or `null` to keep each image's own size. */
  dims: Size | null;
  /** The size of a design that has no saved size and no picture. */
  fallbackSize: Size;
  format: ExportFormat;
  pixelRatio: PixelRatio;
  /** 0 to 1. */
  quality: number;
  /** Aborted when the user cancels the export. */
  signal: AbortSignal;
  thumbnails: ThumbnailItem[];
  transparentBackground: boolean;
  watermark: boolean;
}

async function renderPage(
  { layers }: SourcePage,
  sourceSize: Size,
  job: ThumbnailsExport
): Promise<Uint8Array> {
  const canvas = await renderPageForExport({
    layers,
    sourceSize,
    outputSize: getOutputSize(job.dims ?? sourceSize, job.pixelRatio),
    format: job.format,
    transparentBackground: job.transparentBackground,
  });
  if (job.watermark) {
    watermarkCanvas(canvas);
  }
  const mime = IMAGE_FORMATS.find((f) => f.value === job.format)?.mime;
  return canvasToBytes(canvas, mime ?? "image/png", job.quality);
}

/** One plain name, or one name per page: "Name_page_01.png". */
const fileNamesOf = (
  stem: string,
  pageCount: number,
  format: ExportFormat
): string[] =>
  pageCount === 1
    ? [`${stem}.${format}`]
    : Array.from({ length: pageCount }, (_, i) =>
        pageFileName(stem, i, format)
      );

/** Returns whether the files were written. */
export async function exportThumbnails(
  job: ThumbnailsExport
): Promise<boolean> {
  const { format, signal, thumbnails } = job;
  const folder = await pickFolder({ title: "Select Export Directory" });
  if (!folder) {
    return false;
  }
  const count = thumbnails.length;
  const toastId = toast.loading(`Exporting ${count} thumbnails...`, {
    duration: 0,
  });
  const pickStem = createStemPicker(thumbnails.map((t) => t.name));
  let fileCount = 0;
  try {
    for (const [i, thumbnail] of thumbnails.entries()) {
      toast.loading(`Exporting ${i + 1}/${count}: ${thumbnail.name}...`, {
        duration: 0,
        id: toastId,
      });
      signal.throwIfAborted();
      const saved = await readSaved(thumbnail);
      const size =
        saved.size.width && saved.size.height ? saved.size : job.fallbackSize;
      // Nothing saved at all: an empty page
      const pages = saved.pages.length > 0 ? saved.pages : [{ layers: [] }];
      const stem = await pickStem(thumbnail.name, (candidate) =>
        areFree(folder, fileNamesOf(candidate, pages.length, format))
      );
      const fileNames = fileNamesOf(stem, pages.length, format);
      for (const [pageIndex, page] of pages.entries()) {
        signal.throwIfAborted();
        const bytes = await renderPage(page, size, job);
        signal.throwIfAborted();
        await writeNewFile(folder, fileNames[pageIndex], bytes);
        fileCount++;
      }
    }
    toast.success(`Exported ${fileCount} files`, { id: toastId });
    return true;
  } catch (error) {
    if (signal.aborted) {
      toast.dismiss(toastId);
      return false;
    }
    console.error("Batch export failed:", error);
    toast.error("Export failed", {
      description: messageOf(error),
      id: toastId,
    });
    return false;
  }
}
