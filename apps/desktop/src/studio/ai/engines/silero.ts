// Silence detection engine: Silero VAD (MIT, bundled with the app) in its own
// worker. Needs no account and no download, works offline in any language,
// and never depends on Desert Ant.

import type { PcmAudio } from "@/studio/ai/audio-source";
import type { RunOptions, VadEngine } from "@/studio/ai/engines/types";
import { SILERO_FRAME_MS, SILERO_MODEL_PATH } from "@/studio/ai/silero-vad";
import { WorkerRpc } from "@/studio/ai/worker-rpc";

const worker = new WorkerRpc(
  () =>
    new Worker(new URL("./silero.worker.ts", import.meta.url), {
      type: "module",
      name: "silero-vad",
    })
);

/** Absolute URL of the bundled model (the worker fetches it). */
const modelUrl = (): string =>
  new URL(
    `${import.meta.env.BASE_URL}${SILERO_MODEL_PATH}`,
    window.location.href
  ).href;

export const sileroEngine: VadEngine = {
  id: "silero-vad",
  analyse: async (audio: PcmAudio, options: RunOptions = {}) => {
    // The worker gets a copy: the caller keeps its samples for the next job.
    const samples = audio.samples.slice();
    const probabilities = await worker.call<Float32Array>(
      "analyse",
      { samples, sampleRate: audio.sampleRate, modelUrl: modelUrl() },
      {
        onProgress: options.onProgress,
        signal: options.signal,
        transfer: [samples.buffer],
      }
    );
    return { frameMs: SILERO_FRAME_MS, probabilities };
  },
};
