// The contract with `src-tauri/src/studio/reference.rs`, which measures a
// video file on this computer with ffmpeg for the reference library. Split
// from `native.ts` only for its length; the same rules hold.

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/** How much the picture changed in one frame. */
export interface SceneScore {
  atMs: number;
  /** ffmpeg's scene score, 0 to 1. */
  score: number;
  /** Mean score of the other frames within half a second. */
  around: number;
}

/** A small still (JPEG, longest side 640) in the reference's frames folder. */
export interface FrameSample {
  atMs: number;
  /** File name, e.g. `f_00012500.jpg`. */
  name: string;
  /**
   * 0 for the stills spread over the whole video. 1 and up: one number per
   * burst, a run of stills 125 ms apart, for what changes word by word.
   */
  burst: number;
}

export interface RawReference {
  durationMs: number;
  /** As shown (turned and with the pixel shape applied). */
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  /** Frames with a score of 0.05 and up, in order, at most 20,000. */
  scenes: SceneScore[];
  frames: FrameSample[];
  /** Pauses of 200 ms and up. Empty without sound. */
  silences: { startMs: number; endMs: number }[];
  loudness: { integrated: number; range: number } | null;
}

export interface ReferenceProgress {
  jobId: string;
  /** 0 to 1 over the whole job. */
  fraction: number;
}

export const REFERENCE_PROGRESS_EVENT = "studio-reference-progress";

/**
 * Measures a video. Replaces the stills an earlier run left for
 * `referenceId`. Throws in plain words when the file is gone, is no video,
 * or the job was cancelled.
 */
export const measureReferenceFile = (args: {
  jobId: string;
  referenceId: string;
  path: string;
}): Promise<RawReference> => invoke("studio_reference_measure", { args });

/** Stops a running job; fine when it already ended. */
export const cancelReferenceJob = (jobId: string): Promise<void> =>
  invoke("studio_reference_cancel", { jobId });

/** Deletes every still of the reference except `keep`. */
export const keepReferenceFrames = (args: {
  referenceId: string;
  keep: string[];
}): Promise<void> => invoke("studio_reference_keep_frames", { args });

/** Deletes the reference's folder. */
export const removeReferenceFiles = (referenceId: string): Promise<void> =>
  invoke("studio_reference_remove", { referenceId });

export const onReferenceProgress = (
  handler: (progress: ReferenceProgress) => void
): Promise<UnlistenFn> =>
  listen<ReferenceProgress>(REFERENCE_PROGRESS_EVENT, (event) =>
    handler(event.payload)
  );
