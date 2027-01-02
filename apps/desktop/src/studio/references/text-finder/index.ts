// Finds the words in a still of a reference video: PP-OCR (Apache 2.0,
// bundled with the app) in its own worker. Needs no account and no download,
// works offline, and reads English and the other languages in Latin letters.

import { CancelledError } from "@/studio/ai/engines/types";
import { WorkerRpc } from "@/studio/ai/worker-rpc";
import { createIdleWatch } from "@/studio/references/text-finder/idle-watch";
import type { FindParams } from "@/studio/references/text-finder/text-finder.worker";

/** One line of words. Its place and size are fractions of the picture. */
export interface TextBox {
  text: string;
  /** 0 to 1. */
  confidence: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Folder of the bundled models, relative to the app's public folder. */
const MODELS_PATH = "models/pp-ocr/";
/** The models take up memory; without work they go after this time. */
const IDLE_MS = 60_000;

const worker = new WorkerRpc(
  () =>
    new Worker(new URL("./text-finder.worker.ts", import.meta.url), {
      type: "module",
      name: "text-finder",
    })
);

// Ending the worker frees both sessions and the runtime's own memory, which
// never shrinks while it lives. The next picture starts a new one.
const idleWatch = createIdleWatch(() => worker.terminate(), IDLE_MS);

/** Absolute URL of the folder (the worker fetches from it). */
const modelsUrl = (): string =>
  new URL(`${import.meta.env.BASE_URL}${MODELS_PATH}`, window.location.href)
    .href;

/** The words in one picture, one box per line, from top to bottom. */
export const findText = async (
  image: ImageData,
  options: { signal?: AbortSignal } = {}
): Promise<TextBox[]> => {
  const { signal } = options;
  if (signal?.aborted) {
    throw new CancelledError();
  }
  // The worker gets a copy: the caller measures the same still afterwards.
  const data = image.data.slice();
  const { width, height } = image;
  const params: FindParams = {
    picture: { data, width, height },
    modelsUrl: modelsUrl(),
  };
  idleWatch.enter();
  try {
    return await worker.call<TextBox[]>("find", params, {
      signal,
      transfer: [data.buffer],
    });
  } finally {
    idleWatch.leave();
  }
};
