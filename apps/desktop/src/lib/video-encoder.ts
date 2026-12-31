import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile } from "@ffmpeg/util";
import type { CanvasFrames } from "./gif-encoder";
import { mp4Args } from "./mp4-args";
import { verifiedAssetURL } from "./verified-asset";

let ffmpegInstance: FFmpeg | null = null;
let loadPromise: Promise<FFmpeg> | null = null;

/**
 * Load and initialize FFmpeg WASM
 */
export function loadFFmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance) {
    return Promise.resolve(ffmpegInstance);
  }

  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = (async () => {
    const ffmpeg = new FFmpeg();

    // FFmpeg runs in a module worker, which can only import the ESM build.
    const baseURL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm";

    // Digests are from the official npm @ffmpeg/core 0.12.6 tarball's ESM assets.
    const urls: string[] = [];
    try {
      const coreURL = await verifiedAssetURL(
        `${baseURL}/ffmpeg-core.js`,
        "c972f5abeafcd5f3949e54edfbdc74a9badb27025809feb1945d468ffbcfb7f1",
        128 * 1024,
        "text/javascript"
      );
      urls.push(coreURL);
      const wasmURL = await verifiedAssetURL(
        `${baseURL}/ffmpeg-core.wasm`,
        "2390efa7fb66e7e42dbae15427571a5ffc96b829480904c30f471f0a78967f61",
        33 * 1024 * 1024,
        "application/wasm"
      );
      urls.push(wasmURL);
      await ffmpeg.load({ coreURL, wasmURL });
    } catch (error) {
      loadPromise = null;
      throw error;
    } finally {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
    }

    ffmpegInstance = ffmpeg;
    return ffmpeg;
  })();

  return loadPromise;
}

export interface VideoExportOptions {
  width: number;
  height: number;
  fps?: number;
  bitrate?: string; // e.g., "2M" for 2 Mbps
}

/** The result of `work`, or the reason of the cancel when that comes first. */
async function untilAborted<T>(
  work: Promise<T>,
  signal: AbortSignal
): Promise<T> {
  let stop = () => {
    // Set below
  };
  const aborted = new Promise<never>((_, reject) => {
    stop = () => reject(signal.reason);
  });
  signal.addEventListener("abort", stop);
  if (signal.aborted) {
    stop();
  }
  try {
    return await Promise.race([aborted, work]);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

/** The parts of ffmpeg an export uses. */
export type Mp4Encoder = Pick<
  FFmpeg,
  "deleteFile" | "exec" | "readFile" | "writeFile"
>;

/**
 * Export a sequence of canvas frames as an MP4 video. Rejects as soon as
 * `signal` is aborted.
 */
export async function exportCanvasFramesToMp4(
  frames: CanvasFrames,
  options: VideoExportOptions,
  signal: AbortSignal,
  onProgress?: (progress: number) => void,
  load: () => Promise<Mp4Encoder> = loadFFmpeg
): Promise<Uint8Array> {
  const ffmpeg = await untilAborted(load(), signal);
  const { fps = 30 } = options;
  // Every export shares one ffmpeg file system: names of its own keep the
  // frames of another export, or of one that failed, out of this one.
  const id = crypto.randomUUID();
  const output = `${id}.mp4`;
  const written: string[] = [];
  const removeWritten = async () => {
    for (const name of written) {
      try {
        await ffmpeg.deleteFile(name);
      } catch {
        // ffmpeg made no such file
      }
    }
  };

  try {
    // Write each frame as a PNG file, before the next one is drawn
    let count = 0;
    let totalDuration = 0;
    for await (const { canvas, delay } of frames) {
      count++;
      totalDuration += delay;
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) =>
            b
              ? resolve(b)
              : reject(new Error(`Frame ${count} could not be drawn.`)),
          "image/png"
        );
      });
      const data = await fetchFile(blob);
      const name = `${id}-${String(count - 1).padStart(5, "0")}.png`;
      written.push(name);
      await untilAborted(ffmpeg.writeFile(name, data), signal);
    }

    if (onProgress) {
      onProgress(0.5); // First 50% is writing frames
    }

    // Calculate average frame duration for consistent framerate
    const avgFps = Math.round((count / totalDuration) * 1000) || fps;

    // Run FFmpeg to create MP4
    written.push(output);
    const exitCode = await untilAborted(
      ffmpeg.exec(
        mp4Args(`${id}-%05d.png`, output, { ...options, fps: avgFps })
      ),
      signal
    );
    if (exitCode !== 0) {
      throw new Error(`ffmpeg could not make the MP4 (exit code ${exitCode})`);
    }

    if (onProgress) {
      onProgress(0.9); // 90% done
    }

    // Read the output file
    const data = await untilAborted(ffmpeg.readFile(output), signal);

    if (onProgress) {
      onProgress(1); // 100% done
    }

    return data as Uint8Array;
  } finally {
    const removed = removeWritten();
    // After a cancel ffmpeg first ends the work it is in: nobody waits for it
    if (!signal.aborted) {
      await removed;
    }
  }
}

/**
 * Check if FFmpeg is loaded and ready
 */
export function isFFmpegLoaded(): boolean {
  return ffmpegInstance !== null;
}
