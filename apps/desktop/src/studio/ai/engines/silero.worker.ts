// Web Worker: Silero VAD through onnxruntime-web (WASM, one thread, so it
// needs no cross-origin isolation). Only Silero runs on our own runtime;
// Desert Ant's models are loaded by their SDK in `desert-ant.worker.ts`.

// The WASM-only bundle carries its JS glue; only the binary is fetched, from
// our own build output (Vite copies the file and gives its URL).
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { env, InferenceSession, Tensor } from "onnxruntime-web/wasm";
import {
  SILERO_SAMPLE_RATE,
  SILERO_STATE_SIZE,
  type SileroStep,
  sileroProbabilities,
} from "@/studio/ai/silero-vad";
import { serveRpc, workerScope } from "@/studio/ai/worker-rpc";

interface AnalyseParams {
  samples: Float32Array;
  sampleRate: number;
  /** Absolute URL of `silero_vad.onnx`. */
  modelUrl: string;
}

let session: InferenceSession | null = null;
let sessionUrl: string | null = null;

const loadSession = async (
  params: AnalyseParams
): Promise<InferenceSession> => {
  if (session && sessionUrl === params.modelUrl) {
    return session;
  }
  env.wasm.numThreads = 1;
  env.wasm.wasmPaths = { wasm: ortWasmUrl };
  const response = await fetch(params.modelUrl);
  if (!response.ok) {
    throw new Error("The silence model is missing from this build");
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  session = await InferenceSession.create(bytes, {
    executionProviders: ["wasm"],
  });
  sessionUrl = params.modelUrl;
  return session;
};

serveRpc(workerScope(), {
  analyse: async (raw, context) => {
    const params = raw as AnalyseParams;
    if (params.sampleRate !== SILERO_SAMPLE_RATE) {
      throw new Error(`Silero needs ${SILERO_SAMPLE_RATE} Hz audio`);
    }
    context.progress(null, "Loading the silence model");
    const model = await loadSession(params);
    const rate = new Tensor(
      "int64",
      BigInt64Array.from([BigInt(SILERO_SAMPLE_RATE)]),
      []
    );
    const step: SileroStep = async (input, state) => {
      const outputs = await model.run({
        input: new Tensor("float32", input, [1, input.length]),
        state: new Tensor("float32", state, [2, 1, 128]),
        sr: rate,
      });
      const probability = (outputs.output.data as Float32Array)[0];
      const next = outputs.stateN.data as Float32Array;
      return {
        probability,
        state:
          next.length === SILERO_STATE_SIZE ? Float32Array.from(next) : state,
      };
    };
    const probabilities = await sileroProbabilities(params.samples, step, {
      onProgress: (fraction) => context.progress(fraction, "Listening"),
      cancelled: context.cancelled,
    });
    return { value: probabilities, transfer: [probabilities.buffer] };
  },
});
