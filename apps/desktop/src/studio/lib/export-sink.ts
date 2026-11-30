// The encoder side of the export: one rendered canvas in, encoded bytes out to
// the ffmpeg job (Rust, `studio_export_write`), with back-pressure so the
// render loop never runs ahead of the encoder or of ffmpeg.
//
// Two sinks behind one interface:
// - WebCodecs H.264 (Annex B). ffmpeg copies the stream into MP4 untouched.
// - JPEG frames, for webviews without WebCodecs (WebKitGTK). ffmpeg encodes.

import { type ExportPlan, h264CodecCandidates } from "@/studio/lib/export-plan";
import { type ExportVideoInput, exportWrite } from "@/studio/lib/native";

/** Longest wait for one encoder "dequeue" event before checking again. */
const ENCODER_WAIT_MS = 250;
const KEYFRAME_INTERVAL_SECONDS = 2;
const JPEG_QUALITY = 0.92;
/** Encoded chunks allowed to wait for ffmpeg before the render loop pauses. */
const MAX_PENDING_WRITES = 6;
const MAX_ENCODE_QUEUE = 3;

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

export interface FrameSink {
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

  /** Throws the first write failure. */
  const check = (): void => {
    if (failure) {
      throw failure;
    }
  };
  /** Waits for everything queued so far; throws the first write failure. */
  const drain = async (): Promise<void> => {
    await chain;
    check();
  };

  return {
    attach: (id: string): void => {
      jobId = id;
    },
    write,
    check,
    drain,
    /** Waits for ffmpeg only when too many chunks are queued for it. */
    catchUp: async (): Promise<void> => {
      if (pending > MAX_PENDING_WRITES) {
        await drain();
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
      await writer.catchUp();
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
      await writer.catchUp();
    },
    finish: () => writer.drain(),
    close: () => undefined,
  };
};

/** The H.264 sink when this system can encode the plan's size, else JPEG. */
export const openFrameSink = async (plan: ExportPlan): Promise<FrameSink> => {
  const config = await pickH264Config(plan);
  return config ? createH264Sink(config, plan) : createJpegSink();
};
