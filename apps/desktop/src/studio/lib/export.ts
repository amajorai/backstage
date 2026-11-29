// Export: composes every output frame with the same compositor the preview
// uses, encodes it, and pipes the result to ffmpeg (Rust, `studio_export_*`),
// which muxes the video with the cut and mixed audio.
//
// Two encoder sinks:
// - WebCodecs H.264 (Annex B). ffmpeg copies the stream into MP4 untouched.
// - JPEG frames, for webviews without WebCodecs (WebKitGTK). ffmpeg encodes.

import { convertFileSrc } from "@tauri-apps/api/core";
import { join } from "@tauri-apps/api/path";
import { cueAt, projectCaptionCues } from "@/studio/ai/captions";
import {
  drawFrame,
  type FrameSources,
  frameStateAt,
  layoutFrame,
} from "@/studio/lib/compositor";
import { createCursorSampler } from "@/studio/lib/cursor";
import {
  buildAudioEditList,
  type ExportPlan,
  type ExportSettings,
  frameTimeAt,
  h264CodecCandidates,
  planExport,
} from "@/studio/lib/export-plan";
import { type FrameReader, openFrameReader } from "@/studio/lib/frame-reader";
import {
  type ExportVideoInput,
  exportCancel,
  exportFinish,
  exportStart,
  exportWrite,
} from "@/studio/lib/native";
import type { CursorTrackFile, StudioProject } from "@/studio/types";

export interface ExportProgressInfo {
  frame: number;
  totalFrames: number;
  stage: "preparing" | "rendering" | "finishing";
}

export interface ExportRequest {
  project: StudioProject;
  /** Absolute path of the project folder. */
  projectDir: string;
  cursorTrack: CursorTrackFile | null;
  settings: ExportSettings;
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

const MEDIA_LOAD_TIMEOUT_MS = 20_000;
/** Longest wait for one encoder "dequeue" event before checking again. */
const ENCODER_WAIT_MS = 250;
const KEYFRAME_INTERVAL_SECONDS = 2;
const JPEG_QUALITY = 0.92;
/** Encoded chunks allowed to wait for ffmpeg before the render loop pauses. */
const MAX_PENDING_WRITES = 6;
const MAX_ENCODE_QUEUE = 3;

// ---------------------------------------------------------------------------
// Media loading and frame-accurate seeking
// ---------------------------------------------------------------------------

const waitForEvent = (
  target: EventTarget,
  successEvent: string,
  timeoutMs: number,
  what: string
): Promise<void> =>
  new Promise((resolve, reject) => {
    const cleanup = (): void => {
      clearTimeout(timer);
      target.removeEventListener(successEvent, onSuccess);
      target.removeEventListener("error", onError);
    };
    const onSuccess = (): void => {
      cleanup();
      resolve();
    };
    const onError = (): void => {
      cleanup();
      reject(new Error(`${what} failed`));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`${what} timed out`));
    }, timeoutMs);
    target.addEventListener(successEvent, onSuccess, { once: true });
    target.addEventListener("error", onError, { once: true });
  });

const loadImage = async (url: string): Promise<HTMLImageElement> => {
  const image = new Image();
  image.crossOrigin = "anonymous";
  const loaded = waitForEvent(
    image,
    "load",
    MEDIA_LOAD_TIMEOUT_MS,
    "Loading the background image"
  );
  image.src = url;
  await loaded;
  return image;
};

/**
 * Resolves when `target` fires `name`, or after `maxMs` as a safety net. The
 * render loop waits on events, not on a polling timer: timers of a hidden or
 * minimized window are throttled to one per second or less, which would slow
 * an export to a crawl as soon as the user looks at another window.
 */
const nextEvent = (
  target: EventTarget,
  name: string,
  maxMs: number
): Promise<void> =>
  new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      target.removeEventListener(name, done);
      resolve();
    };
    const timer = setTimeout(done, maxMs);
    target.addEventListener(name, done, { once: true });
  });

// ---------------------------------------------------------------------------
// Encoder sinks
// ---------------------------------------------------------------------------

interface FrameSink {
  readonly videoInput: ExportVideoInput;
  /** Called once the ffmpeg job exists. */
  attach: (jobId: string) => void;
  /** Encodes the canvas as frame `index`. Resolves when it may be drawn again. */
  push: (canvas: OffscreenCanvas, index: number) => Promise<void>;
  /** Flushes the encoder and waits until ffmpeg has taken every byte. */
  finish: () => Promise<void>;
  close: () => void;
}

/** Serializes writes to ffmpeg and remembers the first failure. */
const createWriter = () => {
  let jobId: string | null = null;
  let chain: Promise<void> = Promise.resolve();
  let pending = 0;
  let failure: Error | null = null;

  const write = (bytes: Uint8Array): void => {
    pending += 1;
    chain = chain
      .then(async () => {
        if (failure || !jobId) {
          return;
        }
        await exportWrite(jobId, bytes);
      })
      .catch((error: unknown) => {
        failure = error instanceof Error ? error : new Error(String(error));
      })
      .finally(() => {
        pending -= 1;
      });
  };

  return {
    attach: (id: string): void => {
      jobId = id;
    },
    write,
    pending: (): number => pending,
    /** Waits for everything queued so far; throws the first write failure. */
    drain: async (): Promise<void> => {
      await chain;
      if (failure) {
        throw failure;
      }
    },
    check: (): void => {
      if (failure) {
        throw failure;
      }
    },
  };
};

const pickH264Config = async (
  plan: ExportPlan
): Promise<VideoEncoderConfig | null> => {
  if (
    typeof VideoEncoder === "undefined" ||
    typeof VideoFrame === "undefined"
  ) {
    return null;
  }
  for (const codec of h264CodecCandidates(plan.width, plan.height, plan.fps)) {
    const config: VideoEncoderConfig = {
      codec,
      width: plan.width,
      height: plan.height,
      bitrate: plan.videoBitrate,
      framerate: plan.fps,
      latencyMode: "quality",
      avc: { format: "annexb" },
    };
    try {
      const support = await VideoEncoder.isConfigSupported(config);
      if (support.supported) {
        return config;
      }
    } catch {
      // An unknown codec string rejects on some engines: try the next one.
    }
  }
  return null;
};

const createH264Sink = (
  config: VideoEncoderConfig,
  plan: ExportPlan
): FrameSink => {
  const writer = createWriter();
  let encoderFailure: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk) => {
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      writer.write(bytes);
    },
    error: (error) => {
      encoderFailure = error;
    },
  });
  encoder.configure(config);

  const frameDurationUs = 1_000_000 / plan.fps;
  const keyframeEvery = Math.round(plan.fps * KEYFRAME_INTERVAL_SECONDS);

  const throwIfFailed = (): void => {
    if (encoderFailure) {
      throw encoderFailure;
    }
    writer.check();
  };

  return {
    videoInput: "h264",
    attach: writer.attach,
    push: async (canvas, index) => {
      throwIfFailed();
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round(index * frameDurationUs),
        duration: Math.round(frameDurationUs),
      });
      try {
        encoder.encode(frame, { keyFrame: index % keyframeEvery === 0 });
      } finally {
        frame.close();
      }
      // Back-pressure: do not render faster than the encoder and ffmpeg take.
      while (encoder.encodeQueueSize > MAX_ENCODE_QUEUE) {
        throwIfFailed();
        await nextEvent(encoder, "dequeue", ENCODER_WAIT_MS);
      }
      if (writer.pending() > MAX_PENDING_WRITES) {
        await writer.drain();
      }
      throwIfFailed();
    },
    finish: async () => {
      await encoder.flush();
      throwIfFailed();
      await writer.drain();
    },
    close: () => {
      if (encoder.state !== "closed") {
        encoder.close();
      }
    },
  };
};

const createJpegSink = (): FrameSink => {
  const writer = createWriter();
  return {
    videoInput: "mjpeg",
    attach: writer.attach,
    push: async (canvas) => {
      writer.check();
      const blob = await canvas.convertToBlob({
        type: "image/jpeg",
        quality: JPEG_QUALITY,
      });
      writer.write(new Uint8Array(await blob.arrayBuffer()));
      if (writer.pending() > MAX_PENDING_WRITES) {
        await writer.drain();
      }
    },
    finish: () => writer.drain(),
    close: () => undefined,
  };
};

// ---------------------------------------------------------------------------
// The export
// ---------------------------------------------------------------------------

interface LoadedMedia {
  display: FrameReader;
  camera: FrameReader | null;
  background: HTMLImageElement | null;
}

const isAbsolutePath = (path: string): boolean =>
  path.startsWith("/") ||
  /^[A-Za-z]:[\\/]/.test(path) ||
  path.startsWith("\\\\");

const loadMedia = async (
  project: StudioProject,
  projectDir: string,
  signal?: AbortSignal
): Promise<LoadedMedia> => {
  const { sources, edit } = project;
  const urlOf = async (path: string): Promise<string> =>
    convertFileSrc(isAbsolutePath(path) ? path : await join(projectDir, path));

  const display = await openFrameReader(
    await urlOf(sources.display.path),
    sources.display,
    signal
  );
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
      background = await loadImage(await urlOf(edit.frame.background.path));
    }
  } catch (error) {
    display.close();
    camera?.close();
    throw error;
  }
  return { display, camera, background };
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

  const media = await loadMedia(project, projectDir, signal);
  let sink: FrameSink | null = null;
  let jobId: string | null = null;

  try {
    const h264Config = await pickH264Config(plan);
    sink = h264Config ? createH264Sink(h264Config, plan) : createJpegSink();
    const audio = buildAudioEditList(project, (fileName) =>
      // ffmpeg reads these itself, so they are file system paths, not URLs.
      isAbsolutePath(fileName)
        ? fileName
        : `${projectDir.replace(/[\\/]+$/, "")}/${fileName}`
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

    for (let index = 0; index < plan.totalFrames; index++) {
      throwIfCancelled();
      const time = frameTimeAt(edit.clips, plan.fps, index);
      if (!time) {
        break;
      }
      const display = await media.display.frameAt(
        time.sourceMs - sources.display.offsetMs
      );
      // Like the preview: the camera is drawn only while it has a picture.
      const cameraMs = sources.camera
        ? time.sourceMs - sources.camera.offsetMs
        : -1;
      const camera =
        media.camera &&
        sources.camera &&
        cameraMs >= 0 &&
        cameraMs <= sources.camera.durationMs
          ? await media.camera.frameAt(cameraMs)
          : null;
      const frameSources: FrameSources = {
        display: display.image,
        displayWidth: display.width || sources.display.width,
        displayHeight: display.height || sources.display.height,
        camera: camera?.image ?? null,
        cameraWidth: camera?.width,
        cameraHeight: camera?.height,
        backgroundImage: media.background,
        backgroundWidth: media.background?.naturalWidth,
        backgroundHeight: media.background?.naturalHeight,
      };
      drawFrame(
        context,
        layout,
        edit,
        frameSources,
        frameStateAt(edit, sampler, time.sourceMs),
        cueAt(captions, time.outputMs)?.text ?? null
      );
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
    throw error;
  } finally {
    sink?.close();
    media.display.close();
    media.camera?.close();
  }
};
