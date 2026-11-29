// Web Worker shell around `desert-ant.ts`: Voz and Uhm run here so a model
// download, compile or transcription never blocks the editor. All SDK code
// is in `desert-ant.ts`; this file only routes messages.

import {
  detectWithUhm,
  isLicenseFailure,
  loadUhm,
  loadVoz,
  transcribeWithVoz,
} from "@/studio/ai/engines/desert-ant";
import { type RpcReply, serveRpc, workerScope } from "@/studio/ai/worker-rpc";

interface AudioParams {
  /** 16-bit mono WAV (Voz streams it in pieces). */
  wav?: Blob;
  /** Mono samples (Uhm). */
  samples?: Float32Array;
  sampleRate: number;
}

const classify = (error: unknown): RpcReply & { type: "error" } =>
  isLicenseFailure(error)
    ? { id: 0, type: "error", message: "", reason: "license" }
    : {
        id: 0,
        type: "error",
        message: error instanceof Error ? error.message : String(error),
      };

const DOWNLOAD_VOZ = "Downloading the transcription model";
const DOWNLOAD_UHM = "Downloading the filler word model";

serveRpc(
  workerScope(),
  {
    loadVoz: async (_params, context) => {
      context.progress(0, DOWNLOAD_VOZ);
      await loadVoz((fraction) => context.progress(fraction, DOWNLOAD_VOZ));
      return { value: true };
    },
    loadUhm: async (_params, context) => {
      context.progress(0, DOWNLOAD_UHM);
      await loadUhm((fraction) => context.progress(fraction, DOWNLOAD_UHM));
      return { value: true };
    },
    transcribe: async (raw, context) => {
      const { wav } = raw as AudioParams;
      if (!wav) {
        throw new Error("No audio to transcribe");
      }
      context.progress(null, "Loading the transcription model");
      const value = await transcribeWithVoz(
        wav,
        (fraction) => context.progress(fraction, "Transcribing"),
        (fraction) => context.progress(fraction, DOWNLOAD_VOZ)
      );
      return { value };
    },
    detectFillers: async (raw, context) => {
      const { samples, sampleRate } = raw as AudioParams;
      if (!samples) {
        throw new Error("No audio to check");
      }
      context.progress(null, "Listening for filler words");
      const value = await detectWithUhm(samples, sampleRate, (fraction) =>
        context.progress(fraction, DOWNLOAD_UHM)
      );
      return { value };
    },
  },
  classify
);
