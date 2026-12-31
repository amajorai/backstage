// Exports pages with moving pictures as GIF or MP4 files.
import { toast } from "@yusufceng1z/ding-react";
import {
  defaultCreateCanvas,
  renderLayersToCanvas,
} from "@/lib/canvas-renderer";
import { animationDuration, frameAt } from "@/lib/export-animation";
import { showExportFailure } from "@/lib/export-failure";
import type { AnimatedFormat } from "@/lib/export-options";
import { applyJpegMatte } from "@/lib/export-render";
import type { SourcePage } from "@/lib/export-source";
import { askTarget, type PageExport } from "@/lib/export-target";
import { type CanvasFrame, exportCanvasFramesToGif } from "@/lib/gif-encoder";
import { exportCanvasFramesToMp4 } from "@/lib/video-encoder";
import { watermarkCanvas } from "@/lib/watermark";
import type { Layer } from "@/stores/use-editor-store";

export interface AnimatedExport extends PageExport {
  format: AnimatedFormat;
  fps: number;
}

/** The page as it looks at a moment, with moving pictures as still ones. */
const stillLayers = (page: SourcePage, time: number): Layer[] =>
  page.layers.map((layer) =>
    layer.type === "animated-image"
      ? ({
          ...layer,
          type: "image",
          dataUrl: frameAt(layer, time),
        } as unknown as Layer)
      : layer
  );

/**
 * An empty canvas gives its pixels back at once, not when the browser next
 * cleans up.
 */
const releaseCanvas = (canvas: HTMLCanvasElement): void => {
  canvas.width = 0;
  canvas.height = 0;
};

async function drawFrame(
  { dims, sourceSize, watermark }: AnimatedExport,
  layers: Layer[]
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext("2d");
  ctx?.save();
  ctx?.scale(dims.width / sourceSize.width, dims.height / sourceSize.height);
  // The renderer bakes each picture on a canvas of its own
  const scratch: HTMLCanvasElement[] = [];
  try {
    await renderLayersToCanvas(
      layers,
      sourceSize.width,
      sourceSize.height,
      canvas,
      {
        createCanvas: (width, height) => {
          const extra = defaultCreateCanvas(width, height);
          scratch.push(extra);
          return extra;
        },
      }
    );
  } finally {
    scratch.forEach(releaseCanvas);
  }
  ctx?.restore();
  // The files have no transparency: empty parts would turn black
  applyJpegMatte(canvas);
  if (watermark) {
    watermarkCanvas(canvas);
  }
  return canvas;
}

/**
 * Lets the window draw and take clicks, such as one on Cancel. Not a timer:
 * those run once a second while the window is hidden.
 */
const letWindowReact = (): Promise<void> =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

/**
 * Draws one frame when the encoder asks for it and lets go of the one before:
 * a long animation has no more canvases in memory than a short one.
 */
async function* captureFrames(
  job: AnimatedExport,
  page: SourcePage,
  toastId: string
): AsyncGenerator<CanvasFrame> {
  const duration = animationDuration(page.layers);
  const delay = 1000 / job.fps;
  job.signal.throwIfAborted();
  for (let time = 0; time < duration; time += delay) {
    toast.loading(
      `Capturing frames... ${Math.round((time / duration) * 100)}%`,
      { duration: 0, id: toastId }
    );
    const canvas = await drawFrame(job, stillLayers(page, time));
    yield { canvas, delay };
    // The encoder has it now
    releaseCanvas(canvas);
    await letWindowReact();
    job.signal.throwIfAborted();
  }
}

/** Returns whether the files were written. */
export async function exportAnimatedPages(
  job: AnimatedExport
): Promise<boolean> {
  const { dims, format, fps, pageIndices, pages, signal } = job;
  const label = format.toUpperCase();
  const isSingleFile = pageIndices.length === 1;
  const toastId = toast.loading(`Preparing ${label} export...`, {
    duration: 0,
  });
  try {
    const write = await askTarget({
      format,
      isSingleFile,
      label,
      name: job.name,
      pageIndices,
    });
    if (!write) {
      toast.dismiss(toastId);
      return false;
    }
    const video = { width: dims.width, height: dims.height, fps };
    for (const pageIndex of pageIndices) {
      const frames = captureFrames(job, pages[pageIndex], toastId);
      const bytes =
        format === "gif"
          ? await exportCanvasFramesToGif(frames, video)
          : await exportCanvasFramesToMp4(frames, video, signal, (p) =>
              toast.loading(`Encoding MP4... ${Math.round(p * 100)}%`, {
                duration: 0,
                id: toastId,
              })
            );
      signal.throwIfAborted();
      await write(pageIndex, bytes);
    }
    toast.success(
      isSingleFile
        ? `${label} export successful`
        : `Successfully exported ${pageIndices.length} ${label} files`,
      { id: toastId }
    );
    return true;
  } catch (error) {
    if (signal.aborted) {
      toast.dismiss(toastId);
      return false;
    }
    console.error("Animated export failed:", error);
    showExportFailure(`${label} export failed`, error, toastId);
    return false;
  }
}
