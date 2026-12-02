// Frame sources for the exporter: "give me the picture of this track at this
// time", one output frame after the other.
//
// Two readers behind one interface:
// - decoder: reads the MP4 sample table itself and decodes sequentially with
//   WebCodecs. Frames come as fast as the decoder runs (measured about ten
//   times faster than seeking), and it does not depend on timers or on the
//   window being visible.
// - seek: a <video> element moved to each frame. Slow, but plays everything
//   the webview plays. Used when the decoder cannot take the file, and taken
//   over mid-export if the decoder fails.

import { clamp } from "@/studio/lib/math";
import {
  type ByteSource,
  frameIndexAt,
  keyframeBefore,
  type Mp4VideoTrack,
  presentationOrder,
  readVideoTrack,
} from "@/studio/lib/mp4-demux";

export interface ReaderFrame {
  image: CanvasImageSource;
  width: number;
  height: number;
}

export interface FrameReader {
  readonly kind: "decoder" | "seek";
  /**
   * The frame shown at `mediaMs` (the track's own clock, clamped to the
   * track). The picture is valid until the next call or `close`. Calls must
   * not overlap.
   */
  frameAt: (mediaMs: number) => Promise<ReaderFrame>;
  close: () => void;
}

export interface ReaderTrackInfo {
  fps: number;
  durationMs: number;
}

const BLOCK_BYTES = 4 * 1024 * 1024;
const MAX_CACHED_BLOCKS = 4;
/** A server without range support sends the whole file: accept it up to this size. */
const MAX_WHOLE_FILE_BYTES = 256 * 1024 * 1024;
/** Chunks allowed to wait inside the decoder before feeding pauses. */
const MAX_DECODE_QUEUE = 4;
/**
 * No decoder output for this long means it hangs. Generous on purpose: a
 * hardware encoder that is starting up at the same time (measured 15 s on a
 * loaded PC) holds the decoder back until it is ready.
 */
const DECODER_STALL_TIMEOUT_MS = 30_000;
const MEDIA_LOAD_TIMEOUT_MS = 20_000;
const SEEK_TIMEOUT_MS = 10_000;
const HTTP_PARTIAL_CONTENT = 206;
const HTTP_RANGE_NOT_SATISFIABLE = 416;
const FALLBACK_FPS = 60;

// ---------------------------------------------------------------------------
// Reading the file in ranges
// ---------------------------------------------------------------------------

/**
 * Reads a URL in 4 MB blocks with a small cache. Frames of a recording lie one
 * after the other in the file, so sequential decoding costs one request per
 * block, not one per frame.
 */
export const createHttpSource = (
  url: string,
  signal?: AbortSignal
): ByteSource => {
  const blocks = new Map<number, Promise<Uint8Array>>();
  let whole: Uint8Array | null = null;
  // Read through a call: `whole` is set inside `fetchRange` while `read`
  // awaits, which the type checker cannot see on the variable itself.
  const wholeFile = (): Uint8Array | null => whole;

  const fetchRange = async (
    start: number,
    length: number
  ): Promise<Uint8Array> => {
    const response = await fetch(url, {
      headers: { Range: `bytes=${start}-${start + length - 1}` },
      signal,
    });
    if (response.status === HTTP_PARTIAL_CONTENT) {
      return new Uint8Array(await response.arrayBuffer());
    }
    if (response.status === HTTP_RANGE_NOT_SATISFIABLE) {
      return new Uint8Array(0);
    }
    if (!response.ok) {
      throw new Error(`Reading the recording failed (${response.status})`);
    }
    // The range was ignored and the whole file is on its way.
    const declared = Number(response.headers.get("content-length") ?? 0);
    if (!(declared > 0 && declared <= MAX_WHOLE_FILE_BYTES)) {
      await response.body?.cancel();
      throw new Error("The recording cannot be read in parts");
    }
    whole = new Uint8Array(await response.arrayBuffer());
    return whole.subarray(start, start + length);
  };

  const block = (index: number): Promise<Uint8Array> => {
    const cached = blocks.get(index);
    if (cached) {
      // Move to the end: the map's order is the eviction order.
      blocks.delete(index);
      blocks.set(index, cached);
      return cached;
    }
    const loading = fetchRange(index * BLOCK_BYTES, BLOCK_BYTES);
    blocks.set(index, loading);
    loading.catch(() => blocks.delete(index));
    if (blocks.size > MAX_CACHED_BLOCKS) {
      const [oldest] = blocks.keys();
      if (oldest !== undefined) {
        blocks.delete(oldest);
      }
    }
    return loading;
  };

  return {
    read: async (offset, length) => {
      if (length <= 0) {
        return new Uint8Array(0);
      }
      if (whole) {
        return whole.subarray(offset, offset + length);
      }
      const first = Math.floor(offset / BLOCK_BYTES);
      const last = Math.floor((offset + length - 1) / BLOCK_BYTES);
      if (last - first >= MAX_CACHED_BLOCKS - 1) {
        // Larger than the cache (a big index): one request for all of it.
        return fetchRange(offset, length);
      }
      const result = new Uint8Array(length);
      let written = 0;
      for (let index = first; index <= last; index++) {
        const data = await block(index);
        const file = wholeFile();
        if (file) {
          return file.subarray(offset, offset + length);
        }
        const blockStart = index * BLOCK_BYTES;
        const from = Math.max(0, offset - blockStart);
        const to = Math.min(data.byteLength, offset + length - blockStart);
        if (to > from) {
          result.set(data.subarray(from, to), written);
          written += to - from;
        }
        if (data.byteLength < BLOCK_BYTES) {
          break; // End of the file.
        }
      }
      return written === length ? result : result.subarray(0, written);
    },
  };
};

// ---------------------------------------------------------------------------
// Decoder reader
// ---------------------------------------------------------------------------

const frameOf = (frame: VideoFrame): ReaderFrame => ({
  image: frame,
  width: frame.displayWidth,
  height: frame.displayHeight,
});

/** Exported for tests; the app goes through `openFrameReader`. */
export const createDecoderReader = (
  source: ByteSource,
  track: Mp4VideoTrack,
  config: VideoDecoderConfig
): FrameReader => {
  const { samples } = track;
  const order = presentationOrder(samples);
  /** Decoded frames not yet asked for, by ascending time. */
  const queue: VideoFrame[] = [];
  let current: VideoFrame | null = null;
  /** Index of the sample fed to the decoder next. */
  let next = 0;
  /** Every sample was fed and the decoder was asked for the rest. */
  let ended = false;
  /** The decoder has handed out its last frame. */
  let flushed = false;
  /** Counts restarts, so a flush of an earlier run is ignored. */
  let run = 0;
  let failure: Error | null = null;
  let closed = false;
  let wake: (() => void) | null = null;

  const notify = (): void => {
    const resolve = wake;
    wake = null;
    resolve?.();
  };

  const decoder = new VideoDecoder({
    output: (frame) => {
      if (closed) {
        frame.close();
        return;
      }
      // Decoders emit in presentation order; insert sorted all the same.
      let at = queue.length;
      while (at > 0 && (queue[at - 1]?.timestamp ?? 0) > frame.timestamp) {
        at -= 1;
      }
      queue.splice(at, 0, frame);
      notify();
    },
    error: (error) => {
      failure = error;
      notify();
    },
  });
  decoder.addEventListener("dequeue", notify);
  decoder.configure(config);

  /** Resolves at the next decoder output, dequeue or error. */
  const progress = (): Promise<void> =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        wake = null;
        reject(new Error("The video decoder stopped responding"));
      }, DECODER_STALL_TIMEOUT_MS);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });

  const dropFrames = (): void => {
    for (const frame of queue) {
      frame.close();
    }
    queue.length = 0;
    current?.close();
    current = null;
  };

  const restart = (from: number): void => {
    decoder.reset();
    decoder.configure(config);
    dropFrames();
    next = from;
    ended = false;
    flushed = false;
    run += 1;
  };

  /**
   * Asks the decoder for the frames it still holds. NOT awaited: a decoder
   * hands out a few frames at a time and waits until they are closed, so a
   * flush only ends while `frameAt` keeps taking frames from the queue.
   */
  const finish = (): void => {
    ended = true;
    const flushedRun = run;
    decoder.flush().then(
      () => {
        if (flushedRun === run) {
          flushed = true;
          notify();
        }
      },
      (error: unknown) => {
        // A restart or a close aborts the flush: not a failure.
        if (flushedRun === run && !closed) {
          failure = error instanceof Error ? error : new Error(String(error));
          notify();
        }
      }
    );
  };

  const feed = async (index: number): Promise<void> => {
    const sample = samples[index];
    if (!sample) {
      return;
    }
    const data = await source.read(sample.offset, sample.size);
    if (data.byteLength !== sample.size) {
      throw new Error("The recording file is cut short");
    }
    if (closed) {
      return;
    }
    decoder.decode(
      new EncodedVideoChunk({
        type: sample.keyframe ? "key" : "delta",
        timestamp: sample.ptsUs,
        duration: sample.durationUs,
        data,
      })
    );
  };

  const frameAt = async (mediaMs: number): Promise<ReaderFrame> => {
    const target = frameIndexAt(samples, order, Math.round(mediaMs * 1000));
    const targetUs = samples[target]?.ptsUs ?? 0;
    if (current?.timestamp === targetUs) {
      return frameOf(current);
    }
    const start = keyframeBefore(samples, target);
    const goesBack = current !== null && targetUs < current.timestamp;
    // `start > next`: a key frame lies between here and the target, so the
    // frames up to it need not be decoded at all (a cut, or a fast clip).
    if (goesBack || start > next) {
      restart(start);
    }

    while (true) {
      if (failure) {
        throw failure;
      }
      if (closed) {
        throw new Error("The frame reader is closed");
      }
      while (queue.length > 0 && (queue[0]?.timestamp ?? 0) < targetUs) {
        queue.shift()?.close();
      }
      // The wanted frame, or the next later one if the file lacks it.
      const head = queue.shift();
      if (head) {
        current?.close();
        current = head;
        return frameOf(head);
      }
      if (next < samples.length) {
        if (decoder.decodeQueueSize > MAX_DECODE_QUEUE) {
          await progress();
          continue;
        }
        const index = next;
        next += 1;
        await feed(index);
        continue;
      }
      if (!ended) {
        finish();
        continue;
      }
      if (!flushed) {
        await progress();
        continue;
      }
      if (current) {
        return frameOf(current); // Past the last frame: hold it.
      }
      throw new Error("The recording has no picture at this time");
    }
  };

  return {
    kind: "decoder",
    frameAt,
    close: () => {
      if (closed) {
        return;
      }
      closed = true;
      dropFrames();
      decoder.removeEventListener("dequeue", notify);
      if (decoder.state !== "closed") {
        decoder.close();
      }
      notify();
    },
  };
};

/**
 * A decoder reader for an H.264 MP4, or null when this system or this file
 * cannot be decoded that way. The first frame is decoded before it returns,
 * so a reader that is handed out has proven that it works.
 */
export const createDecoderFrameReader = async (
  url: string,
  signal?: AbortSignal
): Promise<FrameReader | null> => {
  if (
    typeof VideoDecoder === "undefined" ||
    typeof EncodedVideoChunk === "undefined"
  ) {
    return null;
  }
  let reader: FrameReader | null = null;
  try {
    const source = createHttpSource(url, signal);
    const track = await readVideoTrack(source);
    if (!track) {
      return null;
    }
    const config: VideoDecoderConfig = {
      codec: track.codec,
      codedWidth: track.width,
      codedHeight: track.height,
      description: track.description,
    };
    const support = await VideoDecoder.isConfigSupported(config);
    if (!support.supported) {
      return null;
    }
    reader = createDecoderReader(source, track, config);
    await reader.frameAt(0);
    return reader;
  } catch {
    reader?.close();
    return null;
  }
};

// ---------------------------------------------------------------------------
// Seek reader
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

/**
 * Number of the source frame shown at `seconds`. The exporter compares frame
 * numbers, so a 60 fps export of a 30 fps recording seeks once per source
 * frame and not once per output frame.
 */
export const sourceFrameNumber = (seconds: number, fps: number): number =>
  Math.floor(seconds * fps + 1e-6);

export const createSeekFrameReader = async (
  url: string,
  track: ReaderTrackInfo
): Promise<FrameReader> => {
  const video = document.createElement("video");
  // The asset protocol is another origin: without CORS mode the canvas that
  // draws this video becomes tainted and cannot be read or encoded.
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.preload = "auto";
  video.playsInline = true;
  const loaded = waitForEvent(
    video,
    "loadeddata",
    MEDIA_LOAD_TIMEOUT_MS,
    "Loading the recording"
  );
  video.src = url;
  await loaded;

  const fps =
    Number.isFinite(track.fps) && track.fps >= 1 ? track.fps : FALLBACK_FPS;
  const lastFrame = Math.max(
    0,
    sourceFrameNumber(track.durationMs / 1000, fps) - 1
  );
  let shown = -1;

  return {
    kind: "seek",
    frameAt: async (mediaMs) => {
      const wanted = clamp(
        sourceFrameNumber(Math.max(0, mediaMs) / 1000, fps),
        0,
        lastFrame
      );
      if (wanted !== shown) {
        const seeked = waitForEvent(
          video,
          "seeked",
          SEEK_TIMEOUT_MS,
          "Seeking the recording"
        );
        // The middle of the frame: a time on the boundary can land on the
        // frame before it.
        video.currentTime = (wanted + 0.5) / fps;
        await seeked;
        shown = wanted;
      }
      return {
        image: video,
        width: video.videoWidth,
        height: video.videoHeight,
      };
    },
    close: () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
    },
  };
};

/**
 * The fastest reader that works for this file. If the decoder fails in the
 * middle of an export, the seek reader takes over from that frame on.
 */
export const openFrameReader = async (
  url: string,
  track: ReaderTrackInfo,
  signal?: AbortSignal
): Promise<FrameReader> => {
  let active: FrameReader =
    (await createDecoderFrameReader(url, signal)) ??
    (await createSeekFrameReader(url, track));
  return {
    get kind() {
      return active.kind;
    },
    frameAt: async (mediaMs) => {
      try {
        return await active.frameAt(mediaMs);
      } catch (error) {
        if (active.kind !== "decoder" || signal?.aborted) {
          throw error;
        }
        active.close();
        active = await createSeekFrameReader(url, track);
        return active.frameAt(mediaMs);
      }
    },
    close: () => active.close(),
  };
};
