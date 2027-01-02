// The bundled models read a real picture, through the same code as the
// worker. Only the worker itself and its messages are left out. The circle in
// the picture looks like a letter to them: what they are not sure of is left
// out, as in the app.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { env, InferenceSession } from "onnxruntime-web/wasm";
import { readableLines } from "@/studio/references/measure/text-lines";
import type { TextBox } from "@/studio/references/text-finder";
import { readPlainPng } from "@/studio/references/text-finder/__tests__/read-png";
import { onnxTextModels } from "@/studio/references/text-finder/onnx-models";
import { parseCharacters } from "@/studio/references/text-finder/read-letters";
import { readStill } from "@/studio/references/text-finder/read-still";

const APP_FOLDER = path.resolve(import.meta.dir, "../../../../..");
const MODELS = path.join(APP_FOLDER, "public/models/pp-ocr");
const TIMEOUT_MS = 60_000;
/** How far a side of a box may be from the edge of the letters, in pixels. */
const NEAR = 20;

const workerBefore = globalThis.Worker;
let boxes: TextBox[] = [];

const loadSession = (name: string): Promise<InferenceSession> =>
  InferenceSession.create(readFileSync(path.join(MODELS, name)), {
    executionProviders: ["wasm"],
  });

beforeAll(async () => {
  env.wasm.numThreads = 1;
  env.wasm.wasmBinary = readFileSync(
    createRequire(import.meta.url).resolve(
      "onnxruntime-web/ort-wasm-simd-threaded.wasm"
    )
  );
  const models = onnxTextModels(
    await loadSession("text_detection.onnx"),
    await loadSession("text_recognition.onnx"),
    parseCharacters(readFileSync(path.join(MODELS, "characters.txt"), "utf8"))
  );
  const picture = readPlainPng(path.join(import.meta.dir, "still.png"));
  boxes = readableLines(
    await readStill(picture, models, () => Promise.resolve())
  );
}, TIMEOUT_MS);

afterAll(() => {
  // The runtime puts Node's own kind of worker there.
  globalThis.Worker = workerBefore;
});

/** The side of the box that is furthest from the edge of its letters. */
const furthestSide = (
  box: TextBox,
  letters: { left: number; top: number; right: number; bottom: number }
): number =>
  Math.max(
    Math.abs(box.x * 640 - letters.left),
    Math.abs(box.y * 360 - letters.top),
    Math.abs((box.x + box.width) * 640 - letters.right),
    Math.abs((box.y + box.height) * 360 - letters.bottom)
  );

describe("the bundled text models", () => {
  test("read the title and the caption, one box each", () => {
    expect(boxes.map((box) => box.text)).toEqual([
      "My Morning Routine",
      "wake up at 5 AM",
    ]);
  });

  test("are sure of them", () => {
    expect(boxes.filter((box) => box.confidence <= 0.8)).toEqual([]);
  });

  test("say where they are", () => {
    const [title, caption] = boxes;
    expect(
      furthestSide(title, { left: 44, top: 58, right: 557, bottom: 108 })
    ).toBeLessThan(NEAR);
    expect(
      furthestSide(caption, { left: 177, top: 284, right: 459, bottom: 323 })
    ).toBeLessThan(NEAR);
  });
});
