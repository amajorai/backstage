// EVERYTHING that touches Desert Ant Labs' SDKs lives in this one file:
// loading Voz (speech to text) and Uhm (filler words), running them, and the
// model files their SDK caches. Security reviews and hardens it here.
//
// License rules (Desert Ant Labs Source-Available License 1.2):
// - Voz and Uhm are loaded ONLY through their published SDK packages,
//   unmodified. We never load their weights with our own runtime code, never
//   patch or rebundle the SDK, and never copy their model files: the SDK
//   downloads them from Desert Ant's host and caches them itself.
// - The SDK's own license and telemetry requests (no audio, no text) are
//   never blocked, proxied or faked.
// - Nothing the models return (words, filler spans) goes to a log or to
//   analytics; it is returned to the caller and stored only in the project.
//
// SDK 5.0.0 has no API key (its README: "there is no API key"). SDK 6 adds
// `DesertAnt.configure({ apiKey })`; when the app moves to 6, the key comes
// from the build env `VITE_DESERT_ANT_KEY` and is set in `loadVoz`/`loadUhm`
// below, before the first load. Users are never asked for a key.
//
// The SDKs are imported dynamically, so the main thread can use the cache
// helpers at the bottom without loading a model runtime. The loading
// functions run inside `desert-ant.worker.ts`.

import type { FillerSpan } from "@/studio/ai/engines/types";
import type { EngineWord } from "@/studio/ai/transcript";

type VozModule = typeof import("@desert-ant-labs/voz");
type VozInstance = Awaited<ReturnType<VozModule["Voz"]["load"]>>;
type UhmModule = typeof import("@desert-ant-labs/uhm");
type UhmInstance = Awaited<ReturnType<UhmModule["Uhm"]["load"]>>;

let voz: Promise<VozInstance> | null = null;
let uhm: Promise<UhmInstance> | null = null;

/** Loads Voz once (downloads about 409 MB on first use, then from cache). */
export const loadVoz = (
  onProgress?: (fraction: number) => void
): Promise<VozInstance> => {
  if (!voz) {
    voz = (async () => {
      const [{ Voz }, ort, { default: asyncifyWasmUrl }] = await Promise.all([
        import("@desert-ant-labs/voz"),
        // Voz runs on ONNX Runtime's WebGPU build. It is handed over through
        // the SDK's documented `ort` option with the URL of its .wasm, because
        // the bundler moves that file away from the runtime's script.
        import("onnxruntime-web/webgpu"),
        import("onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url"),
      ]);
      ort.env.wasm.wasmPaths = { wasm: asyncifyWasmUrl };
      return await Voz.load({ ort, onProgress });
    })();
    // A failed load may work later (offline now, online then).
    voz.catch(() => {
      voz = null;
    });
  }
  return voz;
};

/** Loads Uhm once (downloads about 51 MB on first use, then from cache). */
export const loadUhm = (
  onProgress?: (fraction: number) => void
): Promise<UhmInstance> => {
  if (!uhm) {
    uhm = (async () => {
      const { Uhm } = await import("@desert-ant-labs/uhm");
      return await Uhm.load({ onProgress });
    })();
    uhm.catch(() => {
      uhm = null;
    });
  }
  return uhm;
};

export interface VozTranscription {
  words: EngineWord[];
  /** Seconds of audio. */
  duration: number;
  /** Seconds of work. */
  processingTime: number;
  realtimeFactor: number;
}

/**
 * Transcribes a 16 kHz mono WAV. A WAV `Blob` is streamed by the SDK in
 * pieces, so memory does not grow with the length of the recording.
 */
export const transcribeWithVoz = async (
  wav: Blob,
  onProgress: (fraction: number) => void,
  onLoadProgress: (fraction: number) => void
): Promise<VozTranscription> => {
  const model = await loadVoz(onLoadProgress);
  const result = await model.transcribe(wav, { onProgress });
  return {
    words: result.words.map((word) => ({
      text: word.text,
      start: word.start,
      end: word.end,
    })),
    duration: result.duration,
    processingTime: result.processingTime,
    realtimeFactor: result.realtimeFactor,
  };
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
 * Cache API caches that hold a model's files. Voz names its cache
 * `desert-ant-voz-<revision>` (its `platform-browser.js`). Uhm's core caches
 * through the browser too; its names are matched loosely and checked in the
 * harness run. License data is never in these caches and is never touched.
 */
const MODEL_CACHE_PATTERNS: Record<"voz" | "uhm", RegExp> = {
  voz: /^desert-ant-voz(-|$)/,
  uhm: /^desert-ant-uhm(-|$)|litert.*uhm|uhm.*model/i,
};

const modelCacheNames = async (model: "voz" | "uhm"): Promise<string[]> => {
  if (typeof caches === "undefined") {
    return [];
  }
  const names = await caches.keys();
  return names.filter((name) => MODEL_CACHE_PATTERNS[model].test(name));
};

/** True when the model's files are in the browser cache (no download needed). */
export const isModelCached = async (model: "voz" | "uhm"): Promise<boolean> => {
  for (const name of await modelCacheNames(model)) {
    const cache = await caches.open(name);
    if ((await cache.keys()).length > 0) {
      return true;
    }
  }
  return false;
};

/** Deletes the model's cached files. The next use downloads them again. */
export const deleteCachedModel = async (
  model: "voz" | "uhm"
): Promise<void> => {
  for (const name of await modelCacheNames(model)) {
    await caches.delete(name);
  }
};
