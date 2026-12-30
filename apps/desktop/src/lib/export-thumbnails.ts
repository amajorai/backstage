// Exports several images of the gallery into one folder.
import { writeFile } from "@tauri-apps/plugin-fs";
import { toast } from "@yusufceng1z/ding-react";
import { messageOf } from "@/lib/error-message";
import { fileInFolder, uniqueFileStems } from "@/lib/export-file-name";
import {
  type ExportFormat,
  getOutputSize,
  IMAGE_FORMATS,
  type PixelRatio,
  type Size,
} from "@/lib/export-options";
import { canvasToBytes, renderPageForExport } from "@/lib/export-render";
import { toPages } from "@/lib/export-source";
import { loadImage } from "@/lib/load-image";
import { pickFolder } from "@/lib/pick-folder";
import { watermarkCanvas } from "@/lib/watermark";
import {
  type ThumbnailItem,
  useGalleryStore,
} from "@/stores/use-gallery-store";

export interface ThumbnailsExport {
  /** The chosen resolution, or `null` to keep each image's own size. */
  dims: Size | null;
  /** The size of an image that has none saved. */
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

async function renderThumbnail(
  thumbnail: ThumbnailItem,
  job: ThumbnailsExport
): Promise<Uint8Array> {
  const { loadFullImageForId, loadLayerDataForId } = useGalleryStore.getState();
  const sourceSize = {
    width: thumbnail.canvasWidth || job.fallbackSize.width,
    height: thumbnail.canvasHeight || job.fallbackSize.height,
  };
  const outputSize = getOutputSize(job.dims ?? sourceSize, job.pixelRatio);
  const [page] = toPages(await loadLayerDataForId(thumbnail.id));
  // No layers saved: an empty page, then the flat image drawn on it
  const canvas = await renderPageForExport({
    layers: page?.layers ?? [],
    sourceSize,
    outputSize,
    format: job.format,
    transparentBackground: job.transparentBackground,
  });
  const url = page ? null : await loadFullImageForId(thumbnail.id);
  if (url) {
    canvas
      .getContext("2d")
      ?.drawImage(
        await loadImage(url),
        0,
        0,
        outputSize.width,
        outputSize.height
      );
  }
  if (job.watermark) {
    watermarkCanvas(canvas);
  }
  const mime = IMAGE_FORMATS.find((f) => f.value === job.format)?.mime;
  return canvasToBytes(canvas, mime ?? "image/png", job.quality);
}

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
  const stems = uniqueFileStems(thumbnails.map((t) => t.name));
  try {
    for (const [i, thumbnail] of thumbnails.entries()) {
      toast.loading(`Exporting ${i + 1}/${count}: ${thumbnail.name}...`, {
        duration: 0,
        id: toastId,
      });
      signal.throwIfAborted();
      const bytes = await renderThumbnail(thumbnail, job);
      signal.throwIfAborted();
      await writeFile(fileInFolder(folder, `${stems[i]}.${format}`), bytes);
    }
    toast.success(`Exported ${count} thumbnails`, { id: toastId });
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
