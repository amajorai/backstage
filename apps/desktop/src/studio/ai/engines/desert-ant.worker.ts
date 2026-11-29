// Web Worker shell around `desert-ant.ts`: Uhm runs here so a model
// download or a detection never blocks the editor. All SDK code is in
// `desert-ant.ts`; this file only routes messages.

import {
  detectWithUhm,
  isLicenseFailure,
  loadUhm,
} from "@/studio/ai/engines/desert-ant";
import { type RpcReply, serveRpc, workerScope } from "@/studio/ai/worker-rpc";

const classify = (error: unknown): RpcReply & { type: "error" } =>
  isLicenseFailure(error)
    ? { id: 0, type: "error", message: "", reason: "license" }
    : {
        id: 0,
        type: "error",
        message: error instanceof Error ? error.message : String(error),
      };

const DOWNLOAD_UHM = "Downloading the filler word model";

serveRpc(
  workerScope(),
  {
    loadUhm: async (_params, context) => {
      context.progress(0, DOWNLOAD_UHM);
      await loadUhm((fraction) => context.progress(fraction, DOWNLOAD_UHM));
      return { value: true };
    },
    detectFillers: async (raw, context) => {
      const { samples, sampleRate } = raw as {
        samples: Float32Array;
        sampleRate: number;
      };
      context.progress(null, "Listening for filler words");
      const value = await detectWithUhm(samples, sampleRate, (fraction) =>
        context.progress(fraction, DOWNLOAD_UHM)
      );
      return { value };
    },
  },
  classify
);
