// Transcription with NVIDIA Parakeet TDT 0.6B v3 (open weights, CC BY 4.0)
// through parakeet.js (MIT) on onnxruntime-web. Everything that loads or
// stores the model is in this file.
//
// Model files: the ONNX conversion by ysdede on Hugging Face, PINNED to one
// revision in every URL (never `main`), so the same app always runs the same
// weights. The license allows self hosting: `PARAKEET_BASE_URL` is the one
// place to change for an on-prem build.
//
// Per machine: WebGPU with `shader-f16` runs the fp16 encoder (1,182 MB) on the
// GPU; anything else runs the int8 encoder (622 MB) on the CPU (WASM). Both
// use the int8 decoder (17 MB), the `nemo128` preprocessor and the vocabulary.
// Files are downloaded once and kept in the browser Cache API under
// `PARAKEET_CACHE_NAME`; "Delete" in Settings removes that cache.
//
// Transcripts never leave the PC and are never logged.

import type { EngineWord } from "@/studio/ai/transcript";

export const PARAKEET_ENGINE_ID = "parakeet-tdt-0.6b-v3";
export const PARAKEET_MODEL_NAME = "NVIDIA Parakeet TDT 0.6B v3";
export const PARAKEET_REPO = "ysdede/parakeet-tdt-0.6b-v3-onnx";
export const PARAKEET_REVISION = "e5356bf6e24bdb7a269536b0e9e7869bc034b893";
export const PARAKEET_BASE_URL = `https://huggingface.co/${PARAKEET_REPO}/resolve/${PARAKEET_REVISION}/`;
/** Cache API name; the revision is part of it, so a new pin never reads old files. */
export const PARAKEET_CACHE_NAME = `parakeet-tdt-0.6b-v3-${PARAKEET_REVISION}`;

export type ParakeetBackend = "webgpu" | "wasm";

export interface ParakeetFiles {
  encoder: string;
  decoder: string;
  preprocessor: string;
  tokenizer: string;
}

/** File names per backend (as in the pinned repo). */
export const PARAKEET_FILES: Record<ParakeetBackend, ParakeetFiles> = {
  webgpu: {
    encoder: "encoder-model.fp16.onnx",
    decoder: "decoder_joint-model.int8.onnx",
    preprocessor: "nemo128.onnx",
    tokenizer: "vocab.txt",
  },
  wasm: {
    encoder: "encoder-model.int8.onnx",
    decoder: "decoder_joint-model.int8.onnx",
    preprocessor: "nemo128.onnx",
    tokenizer: "vocab.txt",
  },
};

/** Download size per backend, for Settings. */
export const PARAKEET_SIZE_LABEL: Record<ParakeetBackend, string> = {
  webgpu: "1.2 GB (runs on the graphics card)",
  wasm: "640 MB (runs on the processor)",
};

let backendOverride: ParakeetBackend | null = null;

/** Forces a backend for the next load (harness measurements only). */
export const overrideParakeetBackend = (
  backend: ParakeetBackend | null
): void => {
  backendOverride = backend;
};

/** WebGPU with half-precision shaders, else the CPU. Works in a worker too. */
export const pickParakeetBackend = async (): Promise<ParakeetBackend> => {
  if (backendOverride) {
    return backendOverride;
  }
  const gpu = (
    navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<{ features: Set<string> } | null> };
    }
  ).gpu;
  const adapter = await gpu?.requestAdapter().catch(() => null);
  return adapter?.features.has("shader-f16") ? "webgpu" : "wasm";
};

const fileUrl = (name: string): string => `${PARAKEET_BASE_URL}${name}`;

const filesOf = (backend: ParakeetBackend): string[] => {
  const files = PARAKEET_FILES[backend];
  return [files.encoder, files.decoder, files.preprocessor, files.tokenizer];
};

/**
 * Bytes of one model file: from the cache, else downloaded (with progress in
 * bytes) and put in the cache. A failed cache write only costs a download
 * next time.
 */
const fetchModelFile = async (
  cache: Cache | null,
  name: string,
  onBytes: (loaded: number, total: number) => void
): Promise<Blob> => {
  const url = fileUrl(name);
  const cached = cache ? await cache.match(url) : undefined;
  if (cached) {
    const blob = await cached.blob();
    onBytes(blob.size, blob.size);
    return blob;
  }
  const response = await fetch(url);
  if (!(response.ok && response.body)) {
    throw new Error(
      `The model file ${name} could not be downloaded (HTTP ${response.status})`
    );
  }
  const total = Number(response.headers.get("content-length")) || 0;
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    parts.push(value);
    loaded += value.byteLength;
    onBytes(loaded, total);
  }
  const blob = new Blob(parts as BlobPart[]);
  if (cache) {
    await cache.put(url, new Response(blob)).catch(() => undefined);
  }
  return blob;
};

/** Downloads (or reads from the cache) every file of a backend. */
const loadFiles = async (
  backend: ParakeetBackend,
  onProgress?: (fraction: number) => void
): Promise<Record<string, Blob>> => {
  const cache =
    typeof caches === "undefined"
      ? null
      : await caches.open(PARAKEET_CACHE_NAME).catch(() => null);
  const names = filesOf(backend);
  const progress = new Map<string, { loaded: number; total: number }>();
  const report = () => {
    let loaded = 0;
    let total = 0;
    for (const entry of progress.values()) {
      loaded += entry.loaded;
      total += entry.total;
    }
    if (total > 0 && progress.size === names.length) {
      onProgress?.(Math.min(1, loaded / total));
    }
  };
  const blobs: Record<string, Blob> = {};
  // One after the other: the encoder alone is over 600 MB.
  for (const name of names) {
    progress.set(name, { loaded: 0, total: 0 });
  }
  for (const name of names) {
    blobs[name] = await fetchModelFile(cache, name, (loaded, total) => {
      progress.set(name, { loaded, total: Math.max(total, loaded) });
      report();
    });
  }
  return blobs;
};

type ParakeetModule = typeof import("parakeet.js");
type ParakeetModel = Awaited<ReturnType<ParakeetModule["fromUrls"]>>;

let model: Promise<{ model: ParakeetModel; backend: ParakeetBackend }> | null =
  null;

/**
 * Loads Parakeet once per worker: downloads the files of the backend this
 * machine supports, then compiles the graphs.
 */
export const loadParakeet = (
  onProgress?: (fraction: number) => void
): Promise<{ model: ParakeetModel; backend: ParakeetBackend }> => {
  if (!model) {
    model = (async () => {
      const backend = await pickParakeetBackend();
      const blobs = await loadFiles(backend, onProgress);
      const [{ fromUrls }, ort, { default: ortWasmUrl }] = await Promise.all([
        import("parakeet.js"),
        import("onnxruntime-web"),
        // parakeet.js would fetch ONNX Runtime's .wasm from a CDN; it is
        // served from the app instead (same module instance, set first).
        import("onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm?url"),
      ]);
      ort.env.wasm.wasmPaths = { wasm: ortWasmUrl };
      const files = PARAKEET_FILES[backend];
      const urls = Object.fromEntries(
        Object.entries(blobs).map(([name, blob]) => [
          name,
          URL.createObjectURL(blob),
        ])
      );
      try {
        const loaded = await fromUrls({
          encoderUrl: urls[files.encoder],
          decoderUrl: urls[files.decoder],
          preprocessorUrl: urls[files.preprocessor],
          tokenizerUrl: urls[files.tokenizer],
          filenames: { encoder: files.encoder, decoder: files.decoder },
          backend,
          preprocessorBackend: "onnx",
          verbose: false,
          enableProfiling: false,
        });
        return { model: loaded, backend };
      } finally {
        for (const url of Object.values(urls)) {
          URL.revokeObjectURL(url);
        }
      }
    })();
    model.catch(() => {
      model = null;
    });
  }
  return model;
};

export interface ParakeetTranscription {
  words: EngineWord[];
  backend: ParakeetBackend;
  /** Seconds of audio per second of work. */
  realtimeFactor: number;
  /** Wall time of the transcription (ms), without loading. */
  ms: number;
}

/** Transcribes 16 kHz mono samples with word times (long audio is windowed). */
export const transcribeWithParakeet = async (
  samples: Float32Array,
  sampleRate: number,
  onLoadProgress?: (fraction: number) => void
): Promise<ParakeetTranscription> => {
  const { model: loaded, backend } = await loadParakeet(onLoadProgress);
  const started = performance.now();
  const result = await loaded.transcribeLongAudio(samples, sampleRate, {
    returnTimestamps: "word",
  });
  const ms = performance.now() - started;
  const seconds = samples.length / sampleRate;
  return {
    words: (result.words ?? []).map((word) => ({
      text: word.text,
      start: word.start_time,
      end: word.end_time,
    })),
    backend,
    realtimeFactor: ms > 0 ? seconds / (ms / 1000) : 0,
    ms,
  };
};

// ---------------------------------------------------------------------------
// Cached files (main thread, Settings > Local AI)
// ---------------------------------------------------------------------------

/** True when every file of this machine's backend is in the cache. */
export const isParakeetCached = async (): Promise<boolean> => {
  if (typeof caches === "undefined") {
    return false;
  }
  if (!(await caches.has(PARAKEET_CACHE_NAME))) {
    return false;
  }
  const cache = await caches.open(PARAKEET_CACHE_NAME);
  const backend = await pickParakeetBackend();
  for (const name of filesOf(backend)) {
    if (!(await cache.match(fileUrl(name)))) {
      return false;
    }
  }
  return true;
};

/** Deletes every cached Parakeet file (any revision). */
export const deleteParakeetCache = async (): Promise<void> => {
  if (typeof caches === "undefined") {
    return;
  }
  for (const name of await caches.keys()) {
    if (name.startsWith("parakeet-tdt-0.6b-v3-")) {
      await caches.delete(name);
    }
  }
};
