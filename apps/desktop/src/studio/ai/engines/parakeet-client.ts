// Main-thread side of the Parakeet worker: the transcription engine behind
// the `types.ts` interface. One worker for the app, so the model loads once
// and every video tab shares it. The model files come from Rust's model
// cache (`parakeet-files.ts`); the worker only compiles and runs them.

import type { PcmAudio } from "@/studio/ai/audio-source";
import {
  overrideParakeetBackend,
  PARAKEET_ENGINE_ID,
  PARAKEET_MODEL_NAME,
  PARAKEET_REVISION,
  type ParakeetBackend,
  type ParakeetTranscription,
  pickParakeetBackend,
} from "@/studio/ai/engines/parakeet";
import { fetchParakeetFiles } from "@/studio/ai/engines/parakeet-files";
import type {
  RunOptions,
  TranscriptionEngine,
  TranscriptionResult,
} from "@/studio/ai/engines/types";
import { WorkerRpc } from "@/studio/ai/worker-rpc";

const DOWNLOAD = "Downloading the transcription model";
const LOAD = "Loading the transcription model";

const worker = new WorkerRpc(
  () =>
    new Worker(new URL("./parakeet.worker.ts", import.meta.url), {
      type: "module",
      name: "parakeet",
    })
);

interface Loading {
  promise: Promise<ParakeetBackend>;
  signal?: AbortSignal;
}

let loading: Loading | null = null;

/**
 * Makes sure the worker has the model: asks it first (a worker that was
 * stopped or crashed starts empty), else downloads the files, reads them from
 * the cache and hands them over. Callers at the same time share one load; it
 * follows the options of the first. A cancelled load is not shared.
 */
const ensureLoaded = (options: RunOptions): Promise<ParakeetBackend> => {
  if (loading && !loading.signal?.aborted) {
    return loading.promise;
  }
  const promise = (async () => {
    const current = await worker.call<ParakeetBackend | null>("status", {});
    if (current) {
      return current;
    }
    options.onProgress?.(null, DOWNLOAD);
    const backend = await pickParakeetBackend();
    const files = await fetchParakeetFiles(backend, {
      onProgress: (fraction) => options.onProgress?.(fraction, DOWNLOAD),
      signal: options.signal,
    });
    options.onProgress?.(null, LOAD);
    await worker.call("load", { backend, files }, { signal: options.signal });
    return backend;
  })();
  loading = { promise, signal: options.signal };
  const settle = () => {
    if (loading?.promise === promise) {
      loading = null;
    }
  };
  promise.then(settle, settle);
  return promise;
};

export const parakeetEngine: TranscriptionEngine = {
  id: PARAKEET_ENGINE_ID,
  transcribe: async (
    audio: PcmAudio,
    options: RunOptions = {}
  ): Promise<TranscriptionResult> => {
    await ensureLoaded(options);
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
  onProgress?: RunOptions["onProgress"],
  signal?: AbortSignal
): Promise<{ backend: ParakeetBackend }> => ({
  backend: await ensureLoaded({ onProgress, signal }),
});

/**
 * Measurements only (harness): unloads the model and makes the next load use
 * the given backend (null goes back to picking per machine).
 */
export const forceParakeetBackend = (backend: ParakeetBackend | null): void => {
  worker.terminate();
  overrideParakeetBackend(backend);
};

/** Frees the model's memory (the next transcription loads it again). */
export const unloadParakeet = (): void => {
  worker.terminate();
};
