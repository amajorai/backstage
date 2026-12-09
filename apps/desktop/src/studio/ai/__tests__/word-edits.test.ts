import { describe, expect, test } from "bun:test";
import {
  cleanWordText,
  correctedWords,
  keepOnlyCutRanges,
  keepSourceRange,
  MAX_WORD_FIX_LENGTH,
  restoreSourceRange,
  sanitizeWordFixes,
  selectionCounts,
  withWordFix,
  wordBounds,
  wordKey,
} from "@/studio/ai/word-edits";
import type { TranscriptWord } from "@/studio/types";

const word = (text: string, start: number, end: number): TranscriptWord => ({
  text,
  start,
  end,
});

const WORDS: TranscriptWord[] = [
  word("Hello", 1000, 1400),
  word("there", 1500, 1900),
  word("this", 3000, 3200),
  word("is", 3250, 3350),
  word("Backstage", 3400, 4000),
];

describe("word bounds", () => {
  test("ordered, clamped, null without words", () => {
    expect(wordBounds(WORDS, 3, 1)).toEqual([1, 3]);
    expect(wordBounds(WORDS, -4, 99)).toEqual([0, 4]);
    expect(wordBounds([], 0, 0)).toBeNull();
  });
});

describe("keep only", () => {
  test("keeps the words with half of each pause around them", () => {
    expect(keepSourceRange(WORDS, 1, 3)).toEqual({ start: 1450, end: 3375 });
  });

  test("at the ends of the transcript it keeps a short pad", () => {
    expect(keepSourceRange(WORDS, 0, 0)).toEqual({ start: 880, end: 1450 });
    expect(keepSourceRange(WORDS, 4, 4)).toEqual({ start: 3375, end: 4120 });
    expect(keepSourceRange([word("a", 50, 100)], 0, 0)).toEqual({
      start: 0,
      end: 220,
    });
  });

  test("cuts everything before and after, nothing empty", () => {
    expect(keepOnlyCutRanges(WORDS, 3, 1, 10_000)).toEqual([
      { start: 0, end: 1450 },
      { start: 3375, end: 10_000 },
    ]);
    expect(keepOnlyCutRanges(WORDS, 0, 4, 4000)).toEqual([
      { start: 0, end: 880 },
    ]);
    expect(keepOnlyCutRanges([], 0, 0, 4000)).toEqual([]);
  });
});

describe("restore", () => {
  test("toward kept neighbours it reaches their middle, so no sliver stays cut", () => {
    const kept = [true, false, false, true, true];
    expect(restoreSourceRange(WORDS, kept, 1, 2)).toEqual({
      start: 1200,
      end: 3300,
    });
  });

  test("toward cut neighbours it takes half the pause, at most 120 ms", () => {
    const kept = [false, false, false, false, false];
    expect(restoreSourceRange(WORDS, kept, 2, 2)).toEqual({
      start: 2880,
      end: 3225,
    });
  });

  test("at the ends of the transcript it takes a short pad, never before 0", () => {
    const kept = [false, false, false, false, false];
    expect(restoreSourceRange(WORDS, kept, 0, 0)).toEqual({
      start: 880,
      end: 1450,
    });
    expect(restoreSourceRange(WORDS, kept, 4, 4)).toEqual({
      start: 3375,
      end: 4120,
    });
    expect(restoreSourceRange([word("a", 50, 100)], [false], 0, 0)).toEqual({
      start: 0,
      end: 220,
    });
    expect(restoreSourceRange([], [], 0, 0)).toBeNull();
  });

  test("counts kept and cut words of a selection", () => {
    expect(selectionCounts([true, false, false, true], 0, 3)).toEqual({
      kept: 2,
      cut: 2,
    });
    expect(selectionCounts([true, false], 1, 9)).toEqual({ kept: 0, cut: 1 });
  });
});

describe("corrected words", () => {
  test("a word's key is its source time", () => {
    expect(wordKey(WORDS[0])).toBe("1000:1400");
  });

  test("corrected text is one trimmed line of at most the limit", () => {
    expect(cleanWordText("  New \n  text ")).toBe("New text");
    expect(cleanWordText("x".repeat(200))).toHaveLength(MAX_WORD_FIX_LENGTH);
  });

  test("sanitize keeps valid keys with text and drops the rest", () => {
    const fixes = sanitizeWordFixes({
      "1000:1400": " Hi ",
      bad: "x",
      "1:2": 5,
      "3:4": "   ",
    });
    expect(fixes).toEqual({ "1000:1400": "Hi" });
    expect(sanitizeWordFixes(fixes)).toEqual(fixes);
    expect(sanitizeWordFixes(null)).toBeUndefined();
    expect(sanitizeWordFixes(["a"])).toBeUndefined();
    expect(sanitizeWordFixes({})).toBeUndefined();
    expect(sanitizeWordFixes("1000:1400")).toBeUndefined();
  });

  test("fixes change the text of their words only", () => {
    expect(correctedWords(WORDS, undefined)).toBe(WORDS);
    expect(correctedWords(WORDS, {})).toBe(WORDS);
    const fixed = correctedWords(WORDS, {
      "3400:4000": "BackStage",
      "1500:1900": 7 as unknown as string,
      "9:9": "nobody",
    });
    expect(fixed.map((item) => item.text)).toEqual([
      "Hello",
      "there",
      "this",
      "is",
      "BackStage",
    ]);
    expect(fixed[0]).toBe(WORDS[0]);
    expect(fixed[4]).toEqual({ ...WORDS[4], text: "BackStage" });
  });

  test("setting a fix, and clearing it with empty or heard text", () => {
    const fixes = withWordFix(undefined, WORDS[0], " Hi ");
    expect(fixes).toEqual({ "1000:1400": "Hi" });
    const two = withWordFix(fixes, WORDS[1], "their");
    expect(two).toEqual({ "1000:1400": "Hi", "1500:1900": "their" });
    expect(fixes).toEqual({ "1000:1400": "Hi" });
    expect(withWordFix(two, WORDS[0], "Hello")).toEqual({
      "1500:1900": "their",
    });
    expect(withWordFix(two, WORDS[1], "  ")).toEqual({ "1000:1400": "Hi" });
  });
});
