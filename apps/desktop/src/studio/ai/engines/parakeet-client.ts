// Main-thread side of the Parakeet worker: the transcription engine behind
// the `types.ts` interface. One worker for the app, so the model loads once
// and every video tab shares it.

import type { PcmAudio } from "@/studio/ai/audio-source";
import {
  PARAKEET_ENGINE_ID,
  PARAKEET_MODEL_NAME,
  PARAKEET_REVISION,
  type ParakeetTranscription,
} from "@/studio/ai/engines/parakeet";
import type {
  RunOptions,
  TranscriptionEngine,
  TranscriptionResult,
} from "@/studio/ai/engines/types";
import { WorkerRpc } from "@/studio/ai/worker-rpc";

const worker = new WorkerRpc(
  () =>
    new Worker(new URL("./parakeet.worker.ts", import.meta.url), {
      type: "module",
      name: "parakeet",
    })
);

export const parakeetEngine: TranscriptionEngine = {
  id: PARAKEET_ENGINE_ID,
  transcribe: async (
    audio: PcmAudio,
    options: RunOptions = {}
  ): Promise<TranscriptionResult> => {
    // The worker gets a copy: the caller keeps its samples for the next job.
    const samples = audio.samples.slice();
    const reply = await worker.call<ParakeetTranscription>(
      "transcribe",
      { samples, sampleRate: audio.sampleRate },
      {
        onProgress: options.onProgress,
        signal: options.signal,
        transfer: [samples.buffer],
      }
    );
    return {
      words: reply.words,
      realtimeFactor: reply.realtimeFactor,
      model: {
        engine: PARAKEET_ENGINE_ID,
        name: PARAKEET_MODEL_NAME,
        version: `${PARAKEET_REVISION} (${reply.backend === "webgpu" ? "fp16 encoder, WebGPU" : "int8 encoder, WASM"})`,
      },
    };
  },
};

/** Downloads and loads the model now (Settings > Local AI). */
export const downloadParakeet = async (
  onProgress?: RunOptions["onProgress"]
): Promise<{ backend: "webgpu" | "wasm" }> =>
  await worker.call<{ backend: "webgpu" | "wasm" }>("load", {}, { onProgress });

/**
 * Measurements only (harness): unloads the model and makes the next load use
 * the given backend (null goes back to picking per machine).
 */
export const forceParakeetBackend = async (
  backend: "webgpu" | "wasm" | null
): Promise<void> => {
  worker.terminate();
  await worker.call("overrideBackend", { backend });
};

/** Frees the model's memory (the next transcription loads it again). */
export const unloadParakeet = (): void => {
  worker.terminate();
};
