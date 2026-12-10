// The Uhm filler word engine behind the `types.ts` interface, and what
// Settings > Local AI needs (download, unload). All SDK code is in
// `desert-ant.ts`, loaded on first use; that file says why Uhm runs on the
// page and not in a worker. One loaded model for the app: every video tab
// shares it.

import type { PcmAudio } from "@/studio/ai/audio-source";
import {
  CancelledError,
  type FillerEngine,
  type FillerSpan,
  LicenseCheckError,
  type RunOptions,
} from "@/studio/ai/engines/types";
import { LOCAL_MODELS } from "@/studio/ai/model-catalog";

const DOWNLOAD_UHM = "Downloading the filler word model";

const sdk = () => import("@/studio/ai/engines/desert-ant");

/** Runs SDK work; a license problem becomes the plain License Check message. */
const withUhm = async <T>(
  work: (uhm: Awaited<ReturnType<typeof sdk>>) => Promise<T>
): Promise<T> => {
  const uhm = await sdk();
  try {
    return await work(uhm);
  } catch (error) {
    throw uhm.isLicenseFailure(error) ? new LicenseCheckError() : error;
  }
};

export const uhmEngine: FillerEngine = {
  id: LOCAL_MODELS.uhm.engine,
  detect: async (
    audio: PcmAudio,
    options: RunOptions = {}
  ): Promise<FillerSpan[]> => {
    if (options.signal?.aborted) {
      throw new CancelledError();
    }
    options.onProgress?.(null, "Listening for filler words");
    const fillers = await withUhm((uhm) =>
      uhm.detectWithUhm(audio.samples, audio.sampleRate, (fraction) =>
        options.onProgress?.(fraction, DOWNLOAD_UHM)
      )
    );
    // The SDK cannot stop halfway: a cancel drops the result.
    if (options.signal?.aborted) {
      throw new CancelledError();
    }
    return fillers;
  },
};

/**
 * Downloads Uhm now (Settings > Local AI) and keeps it loaded. The SDK cannot
 * stop a load halfway: a cancel only stops waiting for it (the caller drops
 * the model with `unloadUhm`).
 */
export const downloadUhm = async (
  onProgress?: RunOptions["onProgress"],
  signal?: AbortSignal
): Promise<void> => {
  if (signal?.aborted) {
    throw new CancelledError();
  }
  onProgress?.(0, DOWNLOAD_UHM);
  const cancelled = new Promise<never>((_resolve, reject) =>
    signal?.addEventListener("abort", () => reject(new CancelledError()), {
      once: true,
    })
  );
  // An abort after the load ended rejects with nobody waiting.
  cancelled.catch(() => undefined);
  await Promise.race([
    withUhm((uhm) =>
      uhm.loadUhm((fraction) => onProgress?.(fraction, DOWNLOAD_UHM))
    ),
    cancelled,
  ]);
};

/** Frees the memory of the loaded model. */
export const unloadUhm = (): void => {
  sdk()
    .then((uhm) => uhm.disposeUhm())
    .catch(() => undefined);
};
