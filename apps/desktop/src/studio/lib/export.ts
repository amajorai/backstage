// Export: composes every output frame with the same compositor the preview
// uses, encodes it (`export-sink.ts`), and pipes the result to ffmpeg (Rust,
// `studio_export_*`), which muxes the video with the cut and mixed audio.

import { convertFileSrc } from "@tauri-apps/api/core";
import { join } from "@tauri-apps/api/path";
import { drawWatermark } from "@/lib/watermark";
import { captionFrameAt, projectCaptionCues } from "@/studio/ai/captions";
import { loadCaptionFont } from "@/studio/lib/caption-fonts";
import { type FrameSources, layoutFrame } from "@/studio/lib/compositor";
import { createCursorSampler } from "@/studio/lib/cursor";
import { resolveMedia } from "@/studio/lib/editing/media";
import {
  PictureReaders,
  type PictureSource,
} from "@/studio/lib/export-pictures";
import {
  buildAudioEditList,
  type ExportPlan,
  type ExportSettings,
  planExport,
} from "@/studio/lib/export-plan";
import { type FrameSink, openFrameSink } from "@/studio/lib/export-sink";
import {
  drawPlannedFrame,
  planFrame,
  plannedPictures,
} from "@/studio/lib/frame-plan";
import { openFrameReader } from "@/studio/lib/frame-reader";
import type { FrameReader } from "@/studio/lib/frame-reader/types";
import { loadImage } from "@/studio/lib/media-element";
import { exportCancel, exportFinish, exportStart } from "@/studio/lib/native";
import { loadTitleFonts } from "@/studio/lib/title-fonts";
import type { CursorTrackFile, RecordingProject } from "@/studio/types";

export interface ExportProgressInfo {
  frame: number;
  totalFrames: number;
  stage: "preparing" | "rendering" | "finishing";
}

export interface ExportRequest {
  project: RecordingProject;
  /** Absolute path of the project folder. */
  projectDir: string;
  cursorTrack: CursorTrackFile | null;
  settings: ExportSettings;
  /** Burn the free-version badge into every frame (lib/watermark.ts). */
  watermark: boolean;
  onProgress?: (progress: ExportProgressInfo) => void;
  /** Aborting cancels the job and deletes the partial file. */
  signal?: AbortSignal;
}

export class ExportCancelledError extends Error {
  constructor() {
    super("Export cancelled");
    this.name = "ExportCancelledError";
  }
}

interface LoadedMedia {
  /** Decoded pictures of the clips on screen, by media file and lane. */
  pictures: PictureReaders;
  camera: FrameReader | null;
  background: HTMLImageElement | null;
}

const WINDOWS_DRIVE_PATH = /^[A-Za-z]:[\\/]/;
const TRAILING_SEPARATORS = /[\\/]+$/;

const isAbsolutePath = (path: string): boolean =>
  path.startsWith("/") ||
  WINDOWS_DRIVE_PATH.test(path) ||
  path.startsWith("\\\\");

const loadMedia = async (
  project: RecordingProject,
  projectDir: string,
  signal?: AbortSignal
): Promise<LoadedMedia> => {
  const { sources, edit } = project;
  const urlOf = async (path: string): Promise<string> =>
    convertFileSrc(isAbsolutePath(path) ? path : await join(projectDir, path));

  // A reader of a clip's media opens when the first frame needs it; a
  // transition opens a second one of the same file.
  const pictureSource = (mediaId: string): PictureSource | null => {
    const file = resolveMedia(project, edit, mediaId);
    if (!file || file.kind === "audio") {
      return null;
    }
    const info = {
      offsetMs: file.offsetMs,
      width: file.width,
      height: file.height,
    };
    if (file.kind === "image") {
      return {
        file: info,
        open: async () => {
          const image = await loadImage(
            await urlOf(file.path),
            "Loading an image"
          );
          const frame = {
            image,
            width: image.naturalWidth,
            height: image.naturalHeight,
          };
          return {
            kind: "seek",
            frameAt: () => Promise.resolve(frame),
            close: () => undefined,
          };
        },
      };
    }
    return {
      file: info,
      open: async () => openFrameReader(await urlOf(file.path), file, signal),
    };
  };
  const pictures = new PictureReaders(pictureSource);
  let camera: FrameReader | null = null;
  let background: HTMLImageElement | null = null;
  try {
    if (sources.camera && edit.camera.show) {
      camera = await openFrameReader(
        await urlOf(sources.camera.path),
        sources.camera,
        signal
      );
    }
    if (edit.frame.background.type === "image") {
      background = await loadImage(
        await urlOf(edit.frame.background.path),
        "Loading the background image"
      );
    }
  } catch (error) {
    camera?.close();
    throw error;
  }
  return { pictures, camera, background };
};

type BaseSources = Omit<
  FrameSources,
  "display" | "displayWidth" | "displayHeight"
>;

/**
 * Reads the camera and background of one output frame. `recordingMs` is
 * the recording time on screen, null when no recording shows.
 */
const readBaseSources = async (
  media: LoadedMedia,
  sources: RecordingProject["sources"],
  recordingMs: number | null
): Promise<BaseSources> => {
  // Like the preview: the camera is drawn only while it has a picture.
  const cameraMs =
    sources.camera && recordingMs !== null
      ? recordingMs - sources.camera.offsetMs
      : -1;
  const camera =
    media.camera &&
    sources.camera &&
    cameraMs >= 0 &&
    cameraMs <= sources.camera.durationMs
      ? await media.camera.frameAt(cameraMs)
      : null;
  return {
    camera: camera?.image ?? null,
    cameraWidth: camera?.width,
    cameraHeight: camera?.height,
    backgroundImage: media.background,
    backgroundWidth: media.background?.naturalWidth,
    backgroundHeight: media.background?.naturalHeight,
  };
};

/**
 * Cancels the ffmpeg job as soon as `signal` aborts, also while the render
 * loop is not running: during the encoder flush and while ffmpeg finishes
 * the file (the two GIF passes can take minutes). Returns the unsubscribe.
 */
const cancelJobOnAbort = (
  signal: AbortSignal | undefined,
  jobId: string
): (() => void) => {
  if (!signal) {
    return () => undefined;
  }
  const cancel = (): void => {
    exportCancel(jobId).catch(() => undefined);
  };
  signal.addEventListener("abort", cancel, { once: true });
  return () => signal.removeEventListener("abort", cancel);
};

/**
 * Renders and encodes the whole project to `settings.outputPath`. Resolves
 * with the plan that was used. Rejects with `ExportCancelledError` when the
 * signal aborts; in every failure the partial file is removed by Rust.
 */
export const exportProject = async (
  request: ExportRequest
): Promise<ExportPlan> => {
  const { project, projectDir, settings, onProgress, signal } = request;
  const { sources, edit } = project;
  const plan = planExport(project, settings);
  const throwIfCancelled = (): void => {
    if (signal?.aborted) {
      throw new ExportCancelledError();
    }
  };

  onProgress?.({ frame: 0, totalFrames: plan.totalFrames, stage: "preparing" });
  throwIfCancelled();

  const canvas = new OffscreenCanvas(plan.width, plan.height);
  // Opaque and never read back: lets the engine keep the canvas on the GPU.
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) {
    throw new Error("This system cannot create a canvas for the export");
  }
  const layout = layoutFrame(
    edit.frame,
    plan.width,
    plan.height,
    sources.display.width,
    sources.display.height,
    sources.capture
  );
  const sampler = createCursorSampler(
    request.cursorTrack,
    sources.display.durationMs
  );

  // Captions are burned in with the same lines the preview shows.
  const captions = edit.captions?.enabled
    ? projectCaptionCues(project, edit)
    : [];
  if (captions.length > 0) {
    // A face still loading would burn in the fallback font.
    await loadCaptionFont(edit.captions);
  }
  // Titles too: a face still loading would be burned in as the fallback.
  await loadTitleFonts(edit);

  const media = await loadMedia(project, projectDir, signal);
  let sink: FrameSink | null = null;
  let jobId: string | null = null;
  let stopCancelOnAbort: () => void = () => undefined;

  try {
    sink = await openFrameSink(plan);
    const audio = buildAudioEditList(project, (fileName) =>
      // ffmpeg reads these itself, so they are file system paths, not URLs.
      isAbsolutePath(fileName)
        ? fileName
        : `${projectDir.replace(TRAILING_SEPARATORS, "")}/${fileName}`
    );
    jobId = await exportStart({
      outputPath: settings.outputPath,
      format: settings.format,
      width: plan.width,
      height: plan.height,
      fps: plan.fps,
      durationMs: plan.durationMs,
      videoInput: sink.videoInput,
      videoBitrate: plan.videoBitrate,
      audio,
    });
    sink.attach(jobId);
    stopCancelOnAbort = cancelJobOnAbort(signal, jobId);

    const bounds = { primaryDurationMs: sources.display.durationMs };
    for (let index = 0; index < plan.totalFrames; index++) {
      throwIfCancelled();
      const outputMs = (index * 1000) / plan.fps;
      // The same plan the preview paints: clips, transitions, zoom, cursor.
      const frame = planFrame(edit, bounds, sampler, outputMs);
      const decoded = await media.pictures.read(plannedPictures(frame));
      drawPlannedFrame(
        context,
        layout,
        edit,
        frame,
        await readBaseSources(media, sources, frame.recordingMs),
        (picture) => decoded.get(picture.key) ?? null,
        captionFrameAt(captions, outputMs)
      );
      if (request.watermark) {
        drawWatermark(context);
      }
      await sink.push(canvas, index);
      onProgress?.({
        frame: index + 1,
        totalFrames: plan.totalFrames,
        stage: "rendering",
      });
    }

    throwIfCancelled();
    onProgress?.({
      frame: plan.totalFrames,
      totalFrames: plan.totalFrames,
      stage: "finishing",
    });
    await sink.finish();
    await exportFinish(jobId);
    return plan;
  } catch (error) {
    if (jobId) {
      // Best effort: the job may already be gone when ffmpeg itself failed.
      await exportCancel(jobId).catch(() => undefined);
    }
    // A cancel that ended the job in Rust makes the waiting call fail with
    // Rust's sentence; the caller still gets the cancel, not a failure.
    throw signal?.aborted ? new ExportCancelledError() : error;
  } finally {
    stopCancelOnAbort();
    sink?.close();
    media.pictures.close();
    media.camera?.close();
  }
};
