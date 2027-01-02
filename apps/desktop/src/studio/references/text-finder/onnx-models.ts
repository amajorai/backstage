// The two models through onnxruntime-web. Loads nothing itself, so the worker
// and the test that reads a real picture both use it.

import { type InferenceSession, Tensor } from "onnxruntime-web/wasm";
import type { Planes } from "@/studio/references/text-finder/picture";
import type { TextModels } from "@/studio/references/text-finder/read-still";

const runModel = async (
  session: InferenceSession,
  { data, width, height }: Planes
): Promise<{ data: Float32Array; dims: readonly number[] }> => {
  const [input] = session.inputNames;
  const [output] = session.outputNames;
  const outputs = await session.run({
    [input]: new Tensor("float32", data, [1, 3, height, width]),
  });
  const result = outputs[output];
  return { data: result.data as Float32Array, dims: result.dims };
};

export const onnxTextModels = (
  detection: InferenceSession,
  recognition: InferenceSession,
  characters: readonly string[]
): TextModels => ({
  characters,
  detect: async (picture) => {
    const { data } = await runModel(detection, picture);
    if (data.length !== picture.width * picture.height) {
      throw new Error("The text detection model gave an answer of wrong size");
    }
    return data;
  },
  recognise: async (line) => {
    const { data, dims } = await runModel(recognition, line);
    const [, steps, count] = dims;
    if (count !== characters.length) {
      throw new Error("The list of characters does not fit the text model");
    }
    return { data, steps };
  },
});
