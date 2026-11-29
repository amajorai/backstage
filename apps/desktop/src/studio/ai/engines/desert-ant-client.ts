// Main-thread side of the Desert Ant worker: the Voz and Uhm engines behind
// the `types.ts` interfaces. One worker for the app, so a model loads once
// and every video tab shares it.

import { encodeWav, type PcmAudio } from "@/studio/ai/audio-source";
import type {
  FillerEngine,
  FillerSpan,
  RunOptions,
  TranscriptionEngine,
  TranscriptionResult,
} from "@/studio/ai/engines/types";
import { LOCAL_MODELS } from "@/studio/ai/model-catalog";
import type { EngineWord } from "@/studio/ai/transcript";
import { WorkerRpc } from "@/studio/ai/worker-rpc";

const worker = new WorkerRpc(
  () =>
    new Worker(new URL("./desert-ant.worker.ts", import.meta.url), {
      type: "module",
      name: "desert-ant",
    })
);

interface VozReply {
  words: EngineWord[];
  realtimeFactor: number;
}

export const vozEngine: TranscriptionEngine = {
  id: LOCAL_MODELS.voz.engine,
  transcribe: async (
    audio: PcmAudio,
    options: RunOptions = {}
  ): Promise<TranscriptionResult> => {
    const reply = await worker.call<VozReply>(
      "transcribe",
      { wav: encodeWav(audio.samples, audio.sampleRate) },
      { onProgress: options.onProgress, signal: options.signal }
    );
    return {
      words: reply.words,
      realtimeFactor: reply.realtimeFactor,
      model: {
        engine: LOCAL_MODELS.voz.engine,
        name: LOCAL_MODELS.voz.name,
        version: LOCAL_MODELS.voz.version,
      },
    };
  },
};

export const uhmEngine: FillerEngine = {
  id: LOCAL_MODELS.uhm.engine,
  detect: async (audio: PcmAudio, options: RunOptions = {}) => {
    const samples = audio.samples.slice();
    return await worker.call<FillerSpan[]>(
      "detectFillers",
      { samples, sampleRate: audio.sampleRate },
      {
        onProgress: options.onProgress,
        signal: options.signal,
        transfer: [samples.buffer],
      }
    );
  },
};

/** Downloads a model now (Settings > Local AI) and keeps it loaded. */
export const downloadDesertAntModel = async (
  model: "voz" | "uhm",
  onProgress?: RunOptions["onProgress"]
): Promise<void> => {
  await worker.call(
    model === "voz" ? "loadVoz" : "loadUhm",
    {},
    { onProgress }
  );
};

/** Frees the memory of loaded models (Voz holds about 1.2 GB). */
export const unloadDesertAntModels = (): void => {
  worker.terminate();
};
