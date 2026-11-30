// Decoder reader: reads the MP4 sample table itself and decodes sequentially
// with WebCodecs.

import { createHttpSource } from "@/studio/lib/frame-reader/http-source";
import type { FrameReader, ReaderFrame } from "@/studio/lib/frame-reader/types";
import { type ByteSource, readVideoTrack } from "@/studio/lib/mp4-demux";
import {
  frameIndexAt,
  keyframeBefore,
  presentationOrder,
} from "@/studio/lib/mp4-demux/sample-lookup";
import type { Mp4VideoTrack } from "@/studio/lib/mp4-demux/track";

/** Chunks allowed to wait inside the decoder before feeding pauses. */
const MAX_DECODE_QUEUE = 4;
/**
 * No decoder output for this long means it hangs. Generous on purpose: a
 * hardware encoder that is starting up at the same time (measured 15 s on a
 * loaded PC) holds the decoder back until it is ready.
 */
const DECODER_STALL_TIMEOUT_MS = 30_000;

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
