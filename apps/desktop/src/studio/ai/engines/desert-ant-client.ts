// Main-thread side of the Desert Ant worker: the Uhm filler word engine
// behind the `types.ts` interface. One worker for the app, so the model
// loads once and every video tab shares it.

import type { PcmAudio } from "@/studio/ai/audio-source";
import type {
  FillerEngine,
  FillerSpan,
  RunOptions,
} from "@/studio/ai/engines/types";
import { LOCAL_MODELS } from "@/studio/ai/model-catalog";
import { WorkerRpc } from "@/studio/ai/worker-rpc";

const worker = new WorkerRpc(
  () =>
    new Worker(new URL("./desert-ant.worker.ts", import.meta.url), {
      type: "module",
      name: "desert-ant",
    })
);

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

/** Downloads Uhm now (Settings > Local AI) and keeps it loaded. */
export const downloadUhm = async (
  onProgress?: RunOptions["onProgress"]
): Promise<void> => {
  await worker.call("loadUhm", {}, { onProgress });
};

/** Frees the memory of the loaded model. */
export const unloadUhm = (): void => {
  worker.terminate();
};
