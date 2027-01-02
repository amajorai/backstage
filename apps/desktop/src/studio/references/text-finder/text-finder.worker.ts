// Web Worker: PP-OCR through onnxruntime-web (WASM, one thread, so it needs
// no cross-origin isolation), as `silero.worker.ts` does for silence.

// Everything fetched here is a file of our own build: the runtime's binary
// (Vite copies it and gives its URL) and the models in the public folder.
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { env, InferenceSession } from "onnxruntime-web/wasm";
import { serveRpc, workerScope } from "@/studio/ai/worker-rpc";
import { onnxTextModels } from "@/studio/references/text-finder/onnx-models";
import type { Picture } from "@/studio/references/text-finder/picture";
import { parseCharacters } from "@/studio/references/text-finder/read-letters";
import {
  readStill,
  type TextModels,
} from "@/studio/references/text-finder/read-still";

export interface FindParams {
  picture: Picture;
  /** Absolute URL of the folder with the models, ending in a slash. */
  modelsUrl: string;
}

let loading: Promise<TextModels> | null = null;

const fetchFile = async (name: string, modelsUrl: string) => {
  const response = await fetch(new URL(name, modelsUrl).href);
  if (!response.ok) {
    throw new Error("The text model is missing from this build");
  }
  return response;
};

const loadSession = async (
  name: string,
  modelsUrl: string
): Promise<InferenceSession> => {
  const response = await fetchFile(name, modelsUrl);
  const bytes = new Uint8Array(await response.arrayBuffer());
  return InferenceSession.create(bytes, {
    executionProviders: ["wasm"],
  });
};

const loadModels = async (modelsUrl: string): Promise<TextModels> => {
  env.wasm.numThreads = 1;
  env.wasm.wasmPaths = { wasm: ortWasmUrl };
  const list = await (await fetchFile("characters.txt", modelsUrl)).text();
  const detection = await loadSession("text_detection.onnx", modelsUrl);
  const recognition = await loadSession("text_recognition.onnx", modelsUrl);
  return onnxTextModels(detection, recognition, parseCharacters(list));
};

const getModels = (modelsUrl: string): Promise<TextModels> => {
  loading ??= loadModels(modelsUrl).catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
};

/** One turn of the event loop, in which a cancel can arrive. */
const nextTurn = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

/** A session runs one picture at a time; the others wait here. */
let last: Promise<unknown> = Promise.resolve();

const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
  const result = last.then(job);
  last = result.catch(() => null);
  return result;
};

serveRpc(workerScope(), {
  find: (raw, context) =>
    inTurn(async () => {
      const { picture, modelsUrl } = raw as FindParams;
      const pause = async () => {
        await nextTurn();
        if (context.cancelled()) {
          throw new Error("Cancelled");
        }
      };
      await pause();
      const models = await getModels(modelsUrl);
      return { value: await readStill(picture, models, pause) };
    }),
});
