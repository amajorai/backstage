// Transcription with NVIDIA Parakeet TDT 0.6B v3 (open weights, CC BY 4.0)
// through parakeet.js (MIT) on onnxruntime-web: the pinned model and the
// code that runs it in the worker (`parakeet.worker.ts`).
//
// Model files: the ONNX conversion by ysdede on Hugging Face, PINNED to one
// revision in every URL (never `main`), so the same app always runs the same
// weights. Rust downloads them into the app's model cache and checks each one
// against the size and SHA-256 of the file at that revision
// (`PARAKEET_FILE_INFO`) before it is kept; `parakeet-files.ts` does that on
// the main thread and hands the files to the worker.
//
// Per machine: WebGPU with `shader-f16` runs the fp16 encoder (1,182 MB) on the
// GPU; anything else runs the int8 encoder (622 MB) on the CPU (WASM). Both
// use the int8 decoder (17 MB), the `nemo128` preprocessor and the vocabulary.
//
// Transcripts never leave the PC and are never logged.

import type { EngineWord } from "@/studio/ai/transcript";

export const PARAKEET_ENGINE_ID = "parakeet-tdt-0.6b-v3";
export const PARAKEET_MODEL_NAME = "NVIDIA Parakeet TDT 0.6B v3";
export const PARAKEET_REPO = "ysdede/parakeet-tdt-0.6b-v3-onnx";
export const PARAKEET_REVISION = "e5356bf6e24bdb7a269536b0e9e7869bc034b893";
export const PARAKEET_BASE_URL = `https://huggingface.co/${PARAKEET_REPO}/resolve/${PARAKEET_REVISION}/`;
/**
 * Start of the browser Cache API names versions before 2.0.11 kept the files
 * under. They are only deleted now (Settings > Local AI > Delete).
 */
export const PARAKEET_LEGACY_CACHE_PREFIX = "parakeet-tdt-0.6b-v3-";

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

export interface ParakeetFileInfo {
  bytes: number;
  sha256: string;
}

/**
 * Size and SHA-256 of every file the app can download, at the pinned
 * revision (from the file list Hugging Face gives for that revision). Rust
 * throws away a download that does not match: it is never cached or loaded.
 */
export const PARAKEET_FILE_INFO: Record<string, ParakeetFileInfo> = {
  "encoder-model.fp16.onnx": {
    bytes: 1_238_960_452,
    sha256: "a2bdeeb99cb7e5548818e823127b33854dd0c26f5d0c8da91effdd895ea0e717",
  },
  "encoder-model.int8.onnx": {
    bytes: 652_183_999,
    sha256: "6139d2fa7e1b086097b277c7149725edbab89cc7c7ae64b23c741be4055aff09",
  },
  "decoder_joint-model.int8.onnx": {
    bytes: 18_202_004,
    sha256: "eea7483ee3d1a30375daedc8ed83e3960c91b098812127a0d99d1c8977667a70",
  },
  "nemo128.onnx": {
    bytes: 137_641,
    sha256: "bff2bc1bef1d1185da8bb69419b51c68fc50e88c923654ced2dfe4e055e4e938",
  },
  "vocab.txt": {
    bytes: 102_132,
    sha256: "ba8e4007c65f4bb4358ffe2ecc13d9ccc7a10351151065242b5c3a943e685742",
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

/** The pinned URL of one model file. */
export const parakeetFileUrl = (name: string): string =>
  `${PARAKEET_BASE_URL}${name}`;

/** The files one backend loads. */
export const parakeetFileNames = (backend: ParakeetBackend): string[] => {
  const files = PARAKEET_FILES[backend];
  return [files.encoder, files.decoder, files.preprocessor, files.tokenizer];
};

type ParakeetModule = typeof import("parakeet.js");
type ParakeetModel = Awaited<ReturnType<ParakeetModule["fromUrls"]>>;

interface LoadedParakeet {
  model: ParakeetModel;
  backend: ParakeetBackend;
}

let model: Promise<LoadedParakeet> | null = null;

/** The backend of the model loaded in this worker, or null. */
export const loadedParakeetBackend =
  async (): Promise<ParakeetBackend | null> => {
    const loaded = await model?.catch(() => null);
    return loaded?.backend ?? null;
  };

/**
 * Compiles Parakeet once per worker from the files of `backend` (read from
 * the model cache on the main thread, `parakeet-files.ts`).
 */
export const loadParakeet = (
  backend: ParakeetBackend,
  blobs: Record<string, Blob>
): Promise<LoadedParakeet> => {
  if (!model) {
    model = (async () => {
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
        parakeetFileNames(backend).map((name) => {
          const blob = blobs[name];
          if (!blob) {
            throw new Error(`The model file ${name} was not loaded`);
          }
          return [name, URL.createObjectURL(blob)];
        })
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

/**
 * Transcribes 16 kHz mono samples with word times (long audio is windowed).
 * The model must be loaded first (`loadParakeet`).
 */
export const transcribeWithParakeet = async (
  samples: Float32Array,
  sampleRate: number
): Promise<ParakeetTranscription> => {
  if (!model) {
    throw new Error("The transcription model is not loaded");
  }
  const { model: loaded, backend } = await model;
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
