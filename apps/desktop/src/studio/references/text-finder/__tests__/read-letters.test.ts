import { describe, expect, test } from "bun:test";
import { paint } from "@/studio/references/text-finder/__tests__/paint";
import {
  cutLine,
  decodeLetters,
  type LetterScores,
  parseCharacters,
} from "@/studio/references/text-finder/read-letters";

const CHARACTERS = parseCharacters("a\nb\n");

/** Scores in which each step is this sure of one character ("" for none). */
const scoresOf = (steps: [character: string, sure: number][]): LetterScores => {
  const data = new Float32Array(steps.length * CHARACTERS.length);
  for (const [step, [character, sure]] of steps.entries()) {
    data[step * CHARACTERS.length + CHARACTERS.indexOf(character)] = sure;
  }
  return { data, steps: steps.length };
};

const textOf = (characters: string[]): string =>
  decodeLetters(
    scoresOf(characters.map((character) => [character, 1])),
    CHARACTERS
  ).text;

describe("cutting a line out", () => {
  const white = paint(640, 30, () => [255, 255, 255]);

  test("is 48 high, and a short one is filled up with zeros", () => {
    const area = { left: 10, top: 2, right: 106, bottom: 26 };
    const line = cutLine(white, area);
    expect(line.width).toBe(320);
    expect(line.height).toBe(48);
    expect(line.data.length).toBe(320 * 48 * 3);
    expect(line.data[191]).toBeCloseTo(1, 5);
    expect(line.data[192]).toBe(0);
  });

  test("keeps the shape of a long one", () => {
    const area = { left: 0, top: 2, right: 640, bottom: 26 };
    expect(cutLine(white, area).width).toBe(1280);
  });

  test("has a widest size", () => {
    const area = { left: 0, top: 2, right: 640, bottom: 5 };
    expect(cutLine(white, area).width).toBe(3200);
  });
});

describe("the list of characters", () => {
  test("starts with no letter and ends with a space", () => {
    expect(parseCharacters("a\nb\n")).toEqual(["", "a", "b", " "]);
  });

  test("may have been saved on Windows", () => {
    expect(parseCharacters("a\r\nb\r\n")).toEqual(["", "a", "b", " "]);
  });
});

describe("from scores to letters", () => {
  test("the same letter in a row is one letter", () => {
    expect(textOf(["a", "a", "", "b", "b", "b"])).toBe("ab");
  });

  test("a double letter has a gap between", () => {
    expect(textOf(["a", "", "a", "b"])).toBe("aab");
  });

  test("keeps spaces between words, not around them", () => {
    expect(textOf([" ", "a", " ", "b", "", " "])).toBe("a b");
  });

  test("is as sure as its letters are on average", () => {
    const scores = scoresOf([
      ["a", 0.9],
      ["", 0.2],
      ["b", 0.5],
    ]);
    const { confidence } = decodeLetters(scores, CHARACTERS);
    expect(confidence).toBeCloseTo(0.7, 5);
  });

  test("no letters at all is empty and not sure", () => {
    expect(decodeLetters(scoresOf([["", 1]]), CHARACTERS)).toEqual({
      text: "",
      confidence: 0,
    });
  });
});
