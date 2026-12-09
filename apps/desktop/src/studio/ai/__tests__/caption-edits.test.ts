import { describe, expect, test } from "bun:test";
import { buildCaptionCues, cueAt } from "@/studio/ai/captions";
import { correctedWords } from "@/studio/ai/word-edits";
import type { Clip, TranscriptWord } from "@/studio/types";

/** Words of 300 ms with 100 ms between them, from `at`. */
const run = (at: number, ...texts: string[]): TranscriptWord[] =>
  texts.map((text, index) => ({
    text,
    start: at + index * 400,
    end: at + index * 400 + 300,
  }));

const clip = (id: string, sourceStart: number, sourceEnd: number): Clip => ({
  id,
  sourceStart,
  sourceEnd,
  speed: 1,
});

describe("captions after timeline edits", () => {
  test("after a reorder the cues follow the video, in time order", () => {
    const words = [...run(100, "first"), ...run(2100, "second")];
    const clips = [clip("b", 2000, 4000), clip("a", 0, 2000)];
    const cues = buildCaptionCues(words, clips, { maxWordsPerLine: 1 });
    expect(cues.map((cue) => cue.text)).toEqual(["second", "first"]);
    expect(cues[0].start).toBe(100);
    expect(cues[1].start).toBe(2100);
    expect(cueAt(cues, 2200)?.text).toBe("first");
  });

  test("a moment used twice is captioned twice", () => {
    const clips = [clip("a", 0, 1000), clip("b", 0, 1000)];
    const cues = buildCaptionCues(run(100, "again"), clips, {
      maxWordsPerLine: 1,
    });
    expect(cues.map((cue) => [cue.text, cue.start])).toEqual([
      ["again", 100],
      ["again", 1100],
    ]);
  });

  test("a split inside a word keeps the word whole", () => {
    const clips = [clip("a", 0, 250), clip("b", 250, 2000)];
    const cues = buildCaptionCues(run(100, "whole"), clips, {
      maxWordsPerLine: 1,
    });
    expect(cues).toHaveLength(1);
    expect(cues[0].start).toBe(100);
  });

  test("the last line ends with the video, not after it", () => {
    // "end" finishes 100 ms before the cut, the hold would run 300 ms past.
    const cues = buildCaptionCues(run(0, "the", "end"), [clip("a", 0, 800)], {
      maxWordsPerLine: 8,
    });
    expect(cues).toHaveLength(1);
    expect(cues[0].end).toBe(800);
  });
});

describe("corrected words in captions", () => {
  test("a corrected word is what the captions say", () => {
    const words = run(0, "back", "stage");
    const cues = buildCaptionCues(
      correctedWords(words, { "400:700": "Stage!" }),
      [clip("a", 0, 60_000)],
      { maxWordsPerLine: 8 }
    );
    expect(cues.map((cue) => cue.text)).toEqual(["back Stage!"]);
  });

  test("a corrected word that was cut stays out", () => {
    const words = run(0, "keep", "gone");
    const cues = buildCaptionCues(
      correctedWords(words, { "400:700": "GONE" }),
      [clip("a", 0, 350)],
      { maxWordsPerLine: 8 }
    );
    expect(cues.map((cue) => cue.text)).toEqual(["keep"]);
  });
});
