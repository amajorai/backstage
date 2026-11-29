// EVERYTHING that touches Desert Ant Labs' SDK lives in this one file:
// loading Uhm (filler words), running it, and the model files the SDK caches.
// Security reviews and hardens it here. (Transcription is Parakeet, in
// `parakeet.ts`; Desert Ant is used only for Uhm.)
//
// License rules (Desert Ant Labs Source-Available License 1.2):
// - Uhm is loaded ONLY through its published SDK package, unmodified. We
//   never load its weights with our own runtime code, never patch or
//   rebundle the SDK, and never copy its model files: the SDK downloads them
//   from Desert Ant's host and caches them itself.
// - The SDK's own license and telemetry requests (no audio, no text) are
//   never blocked, proxied or faked.
// - Nothing the model returns (filler spans) goes to a log or to analytics;
//   it is returned to the caller and shown only in the editor.
//
// SDK 5.0.0 has no API key (its README: "there is no API key"). SDK 6 adds
// `DesertAnt.configure({ apiKey })`; when the app moves to 6, the key comes
// from the build env `VITE_DESERT_ANT_KEY` and is set in `loadUhm` below,
// before the first load. Users are never asked for a key.
//
// The SDK is imported dynamically, so the main thread can use the cache
// helpers at the bottom without loading a model runtime. The loading
// functions run inside `desert-ant.worker.ts`.

import type { FillerSpan } from "@/studio/ai/engines/types";

type UhmModule = typeof import("@desert-ant-labs/uhm");
type UhmInstance = Awaited<ReturnType<UhmModule["Uhm"]["load"]>>;

let uhm: Promise<UhmInstance> | null = null;

/** Loads Uhm once (downloads about 51 MB on first use, then from cache). */
export const loadUhm = (
  onProgress?: (fraction: number) => void
): Promise<UhmInstance> => {
  if (!uhm) {
    uhm = (async () => {
      const { Uhm } = await import("@desert-ant-labs/uhm");
      return await Uhm.load({ onProgress });
    })();
    // A failed load may work later (offline now, online then).
    uhm.catch(() => {
      uhm = null;
    });
  }
  return uhm;
};

/** Finds filler words in mono samples. Cuts happen on a click: precision bias. */
export const detectWithUhm = async (
  samples: Float32Array,
  sampleRate: number,
  onLoadProgress: (fraction: number) => void
): Promise<FillerSpan[]> => {
  const model = await loadUhm(onLoadProgress);
  const result = await model.detect(samples, sampleRate, { bias: "precision" });
  return result.fillers.map((filler) => ({
    start: filler.start,
    end: filler.end,
    ...(filler.type ? { label: filler.type } : {}),
  }));
};

const LICENSE_WORDS = /licen[cs]e/i;

/** True for an SDK error about its license (shown with a plain message). */
export const isLicenseFailure = (error: unknown): boolean =>
  LICENSE_WORDS.test(error instanceof Error ? error.message : String(error));

// ---------------------------------------------------------------------------
// Model files the SDK cached (main thread, Settings > Local AI)
// ---------------------------------------------------------------------------

/**
 * Cache API caches that hold Uhm's files. Its core caches through the
 * browser; the names are matched loosely and checked in the harness run.
 * License data is never in these caches and is never touched.
 */
const UHM_CACHE_PATTERN = /^desert-ant-uhm(-|$)|litert.*uhm|uhm.*model/i;

const uhmCacheNames = async (): Promise<string[]> => {
  if (typeof caches === "undefined") {
    return [];
  }
  const names = await caches.keys();
  return names.filter((name) => UHM_CACHE_PATTERN.test(name));
};

/** True when Uhm's files are in the browser cache (no download needed). */
export const isUhmCached = async (): Promise<boolean> => {
  for (const name of await uhmCacheNames()) {
    const cache = await caches.open(name);
    if ((await cache.keys()).length > 0) {
      return true;
    }
  }
  return false;
};

/** Deletes Uhm's cached files. The next use downloads them again. */
export const deleteUhmCache = async (): Promise<void> => {
  for (const name of await uhmCacheNames()) {
    await caches.delete(name);
  }
};
