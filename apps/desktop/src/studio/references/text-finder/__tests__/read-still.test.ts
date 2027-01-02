import { describe, expect, test } from "bun:test";
import { paint } from "@/studio/references/text-finder/__tests__/paint";
import {
  readStill,
  type TextModels,
} from "@/studio/references/text-finder/read-still";

const CHARACTERS = ["", "a", "b", " "];
const WIDTH = 64;

interface Patch {
  top: number;
  bottom: number;
}

/**
 * Models that "see" words from x = 10 to 40 at these heights, and read the
 * given letters in them, one line after the other.
 */
const fakeModels = (patches: Patch[], letters: (line: number) => string) => {
  const seen = { lines: 0 };
  const models: TextModels = {
    characters: CHARACTERS,
    detect: ({ width, height }) => {
      const map = new Float32Array(width * height);
      for (const { top, bottom } of patches) {
        for (let y = top; y < bottom; y += 1) {
          map.fill(0.9, y * width + 10, y * width + 40);
        }
      }
      return Promise.resolve(map);
    },
    recognise: () => {
      const data = new Float32Array(CHARACTERS.length);
      data[CHARACTERS.indexOf(letters(seen.lines))] = 0.75;
      seen.lines += 1;
      return Promise.resolve({ data, steps: 1 });
    },
  };
  return { models, seen };
};

const goOn = () => Promise.resolve();
const grey = (height: number) => paint(WIDTH, height, () => [90, 90, 90]);

const TWO_LINES = [
  { top: 40, bottom: 50 },
  { top: 8, bottom: 18 },
];

describe("reading a still", () => {
  test("gives every line as fractions, from top to bottom", async () => {
    const { models } = fakeModels(TWO_LINES, (line) => (line ? "b" : "a"));
    const [first, second, ...others] = await readStill(grey(64), models, goOn);
    expect(others).toEqual([]);
    expect(first.text).toBe("a");
    expect(second.text).toBe("b");
    expect(first.confidence).toBeCloseTo(0.75, 5);
    // 30 x 10 pixels grow by 300 x 1.4 / 80 = 5.25 on every side.
    expect(first.x).toBeCloseTo(4.75 / 64, 5);
    expect(first.y).toBeCloseTo(2.75 / 64, 5);
    expect(first.width).toBeCloseTo(40.5 / 64, 5);
    expect(first.height).toBeCloseTo(20.5 / 64, 5);
    expect(second.y).toBeCloseTo(34.75 / 64, 5);
  });

  test("leaves out a line without letters", async () => {
    const { models } = fakeModels(TWO_LINES, (line) => (line ? "b" : ""));
    const boxes = await readStill(grey(64), models, goOn);
    expect(boxes.map((box) => box.text)).toEqual(["b"]);
  });

  test("reads only the 40 highest lines of a full page", async () => {
    const patches = Array.from({ length: 45 }, (_, index) => ({
      top: index * 20 + 5,
      bottom: index * 20 + (index < 3 ? 10 : 15),
    }));
    const { models, seen } = fakeModels(patches, () => "a");
    const boxes = await readStill(grey(960), models, goOn);
    expect(seen.lines).toBe(40);
    expect(boxes).toHaveLength(40);
    expect(boxes[0].y * 960).toBeGreaterThan(55);
  });

  test("an empty picture has no words", async () => {
    const { models } = fakeModels(TWO_LINES, () => "a");
    const empty = { data: new Uint8ClampedArray(0), width: 0, height: 0 };
    expect(await readStill(empty, models, goOn)).toEqual([]);
  });

  test("stops before the next line when it was cancelled", async () => {
    const { models, seen } = fakeModels(TWO_LINES, () => "a");
    let calls = 0;
    const pause = () => {
      calls += 1;
      return calls > 2
        ? Promise.reject(new Error("Cancelled"))
        : Promise.resolve();
    };
    await expect(readStill(grey(64), models, pause)).rejects.toThrow(
      "Cancelled"
    );
    expect(seen.lines).toBe(1);
  });
});
