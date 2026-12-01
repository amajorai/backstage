// The small typed interfaces every local model sits behind. The editor and
// the agent tools only see these, so tests use fake engines and a later
// engine (an open Parakeet transcription for offline use) slots in next to
// Desert Ant's without touching the callers.

import type { PcmAudio } from "@/studio/ai/audio-source";
import type { EngineWord } from "@/studio/ai/transcript";
import type { TranscriptModel } from "@/studio/types";

/** 0 to 1, or null while the amount of work is unknown. */
export type ProgressFn = (fraction: number | null, label?: string) => void;

export interface RunOptions {
  onProgress?: ProgressFn;
  signal?: AbortSignal;
}

/** Speech probability per frame (Silero VAD). */
export interface VadAnalysis {
  frameMs: number;
  probabilities: Float32Array;
}

export interface VadEngine {
  readonly id: string;
  analyse: (audio: PcmAudio, options?: RunOptions) => Promise<VadAnalysis>;
}

export interface TranscriptionResult {
  /** Seconds from the start of the audio. */
  words: EngineWord[];
  model: TranscriptModel;
  language?: string;
  /** Audio seconds per second of work, when the engine reports it. */
  realtimeFactor?: number;
}

export interface TranscriptionEngine {
  readonly id: string;
  transcribe: (
    audio: PcmAudio,
    options?: RunOptions
  ) => Promise<TranscriptionResult>;
}

/** A filler sound ("um", "uh", "hmm"), seconds from the start of the audio. */
export interface FillerSpan {
  start: number;
  end: number;
  /** What it sounded like, when the engine says. */
  label?: string;
}

export interface FillerEngine {
  readonly id: string;
  detect: (audio: PcmAudio, options?: RunOptions) => Promise<FillerSpan[]>;
}

export interface AiEngines {
  vad: VadEngine;
  transcription: TranscriptionEngine;
  fillers: FillerEngine;
}

/**
 * A license problem of a model provider (Desert Ant's monthly License Check
 * failed or could not be reached). Shown with its own plain message; the
 * rest of the editor keeps working.
 */
export class LicenseCheckError extends Error {
  constructor(message?: string) {
    super(
      message ??
        "Filler word detection needs to connect once a month to check its license. Connect to the internet and try again."
    );
    this.name = "LicenseCheckError";
  }
}

export class CancelledError extends Error {
  constructor() {
    super("Cancelled");
    this.name = "CancelledError";
  }
}
