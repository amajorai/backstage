// Exports pages with moving pictures as GIF or MP4 files.
import { writeFile } from "@tauri-apps/plugin-fs";
import { toast } from "@yusufceng1z/ding-react";
import { renderLayersToCanvas } from "@/lib/canvas-renderer";
import type { AnimatedFormat } from "@/lib/export-options";
import type { SourcePage } from "@/lib/export-source";
import { askTarget, type PageExport } from "@/lib/export-target";
import { exportCanvasFramesToGif } from "@/lib/gif-encoder";
import { exportCanvasFramesToMp4 } from "@/lib/video-encoder";
import { watermarkCanvas } from "@/lib/watermark";
import type { AnimatedImageLayer, Layer } from "@/stores/use-editor-store";

/** Length of the file when nothing on the page moves. */
const STILL_DURATION_MS = 2000;

export interface AnimatedExport extends PageExport {
  format: AnimatedFormat;
  fps: number;
}

interface CapturedFrame {
  canvas: HTMLCanvasElement;
  delay: number;
}

const durationOf = (layer: AnimatedImageLayer): number =>
  layer.delays.reduce((a, b) => a + b, 0);

/** The picture an animated layer shows at a moment; it starts over at the end. */
function frameAt(layer: AnimatedImageLayer, time: number): string {
  let accumulated = 0;
  for (const [i, delay] of layer.delays.entries()) {
    accumulated += delay;
    if (time < accumulated) {
      return layer.frames[i];
    }
  }
  return layer.frames[
    accumulated ? Math.floor(time / accumulated) % layer.frames.length : 0
  ];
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
  await renderLayersToCanvas(
    layers,
    sourceSize.width,
    sourceSize.height,
    canvas
  );
  ctx?.restore();
  if (watermark) {
    watermarkCanvas(canvas);
  }
  return canvas;
}

async function captureFrames(
  job: AnimatedExport,
  page: SourcePage,
  toastId: string
): Promise<CapturedFrame[]> {
  const animated = page.layers.find((l) => l.type === "animated-image");
  const duration =
    (animated?.type === "animated-image" && durationOf(animated)) ||
    STILL_DURATION_MS;
  const delay = 1000 / job.fps;
  const frames: CapturedFrame[] = [];
  for (let time = 0; time < duration; time += delay) {
    toast.loading(
      `Capturing frames... ${Math.round((time / duration) * 100)}%`,
      { duration: 0, id: toastId }
    );
    frames.push({
      canvas: await drawFrame(job, stillLayers(page, time)),
      delay,
    });
  }
  return frames;
}

/** Returns whether the files were written. */
export async function exportAnimatedPages(
  job: AnimatedExport
): Promise<boolean> {
  const { dims, format, fps, pageIndices, pages } = job;
  const label = format.toUpperCase();
  const isSingleFile = pageIndices.length === 1;
  const toastId = toast.loading(`Preparing ${label} export...`, {
    duration: 0,
  });
  try {
    const pathOf = await askTarget({
      format,
      isSingleFile,
      label,
      name: job.name,
    });
    if (!pathOf) {
      toast.dismiss(toastId);
      return false;
    }
    const video = { width: dims.width, height: dims.height, fps };
    for (const pageIndex of pageIndices) {
      const frames = await captureFrames(job, pages[pageIndex], toastId);
      const blob =
        format === "gif"
          ? await exportCanvasFramesToGif(frames, video)
          : await exportCanvasFramesToMp4(frames, video, (p) =>
              toast.loading(`Encoding MP4... ${Math.round(p * 100)}%`, {
                duration: 0,
                id: toastId,
              })
            );
      await writeFile(
        pathOf(pageIndex),
        new Uint8Array(await blob.arrayBuffer())
      );
    }
    toast.success(
      isSingleFile
        ? `${label} export successful`
        : `Successfully exported ${pageIndices.length} ${label} files`,
      { id: toastId }
    );
    return true;
  } catch (error) {
    console.error("Animated export failed:", error);
    toast.error(`${label} export failed. Check console.`, { id: toastId });
    return false;
  }
}
