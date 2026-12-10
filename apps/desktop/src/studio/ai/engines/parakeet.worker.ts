// Web Worker shell around `parakeet.ts`: the graph compile and the
// transcription never block the editor. The model files arrive from the main
// thread (`parakeet-client.ts`), which reads them from Rust's model cache.
// This file only routes messages.

import {
  loadedParakeetBackend,
  loadParakeet,
  type ParakeetBackend,
  transcribeWithParakeet,
} from "@/studio/ai/engines/parakeet";
import { serveRpc, workerScope } from "@/studio/ai/worker-rpc";

serveRpc(workerScope(), {
  status: async () => ({ value: await loadedParakeetBackend() }),
  load: async (raw) => {
    const { backend, files } = raw as {
      backend: ParakeetBackend;
      files: Record<string, Blob>;
    };
    await loadParakeet(backend, files);
    return { value: { backend } };
  },
  transcribe: async (raw, context) => {
    const { samples, sampleRate } = raw as {
      samples: Float32Array;
      sampleRate: number;
    };
    context.progress(null, "Transcribing");
    const value = await transcribeWithParakeet(samples, sampleRate);
    return { value };
  },
});
