// Web Worker shell around `parakeet.ts`: the download, the graph compile and
// the transcription never block the editor. This file only routes messages.

import {
  loadParakeet,
  overrideParakeetBackend,
  type ParakeetBackend,
  transcribeWithParakeet,
} from "@/studio/ai/engines/parakeet";
import { serveRpc, workerScope } from "@/studio/ai/worker-rpc";

const DOWNLOAD = "Downloading the transcription model";

serveRpc(workerScope(), {
  overrideBackend: (raw) => {
    overrideParakeetBackend(
      (raw as { backend: ParakeetBackend | null }).backend
    );
    return Promise.resolve({ value: true });
  },
  load: async (_params, context) => {
    context.progress(null, DOWNLOAD);
    const { backend } = await loadParakeet((fraction) =>
      context.progress(fraction, DOWNLOAD)
    );
    return { value: { backend } };
  },
  transcribe: async (raw, context) => {
    const { samples, sampleRate } = raw as {
      samples: Float32Array;
      sampleRate: number;
    };
    context.progress(null, "Loading the transcription model");
    await loadParakeet((fraction) => context.progress(fraction, DOWNLOAD));
    context.progress(null, "Transcribing");
    const value = await transcribeWithParakeet(samples, sampleRate);
    return { value };
  },
});
