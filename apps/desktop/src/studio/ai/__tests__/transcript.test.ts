import { describe, expect, test } from "bun:test";
import { planCuts } from "@/studio/ai/cut-plan";
import {
  isWordKept,
  MAX_GAP_TAKEN_MS,
  replaceTranscript,
  selectionToSourceRange,
  toSourceWords,
  transcriptFor,
  wordIndexAtOutput,
  wordIndexAtSource,
  wordSeekTime,
  wordsInRanges,
} from "@/studio/ai/transcript";
import type { Clip, Transcript, TranscriptWord } from "@/studio/types";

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

const transcript = (
  source: Transcript["source"],
  text: string
): Transcript => ({
  source,
  model: { engine: "fake", name: "fake", version: "1" },
  createdAt: "2026-11-29T00:00:00Z",
  words: [word(text, 0, 100)],
});

describe("engine words to source words", () => {
  test("seconds become ms in source time, shifted by the audio offset", () => {
    expect(
      toSourceWords(
        [
          { text: " hi ", start: 0.25, end: 0.5 },
          { text: "you", start: 1.0006, end: 1.2 },
        ],
        3120
      )
    ).toEqual([word("hi", 3370, 3620), word("you", 4121, 4320)]);
  });

  test("empty and broken words are dropped, order and end >= start are enforced", () => {
    expect(
      toSourceWords(
        [
          { text: "b", start: 2, end: 1.5 },
          { text: "   ", start: 0.1, end: 0.2 },
          { text: "a", start: 1, end: 1.2 },
          { text: "nan", start: Number.NaN, end: 3 },
          { text: "c", start: 3, end: Number.NaN },
        ],
        0
      )
    ).toEqual([
      word("a", 1000, 1200),
      word("b", 2000, 2000),
      word("c", 3000, 3000),
    ]);
  });
});

describe("transcripts per source", () => {
  test("re-running replaces the transcript of that source only", () => {
    const first = [transcript("microphone", "old"), transcript("display", "d")];
    const next = replaceTranscript(first, transcript("microphone", "new"));
    expect(next).toHaveLength(2);
    expect(transcriptFor(next, "microphone")?.words[0].text).toBe("new");
    expect(transcriptFor(next, "display")?.words[0].text).toBe("d");
    expect(transcriptFor(next, "systemAudio")).toBeNull();
    expect(transcriptFor(undefined, "microphone")).toBeNull();
    expect(
      replaceTranscript(undefined, transcript("display", "x"))
    ).toHaveLength(1);
  });
});

describe("word under a time", () => {
  test("source time: inside a word, between words, at the edges", () => {
    expect(wordIndexAtSource(WORDS, 999)).toBe(-1);
    expect(wordIndexAtSource(WORDS, 1000)).toBe(0);
    expect(wordIndexAtSource(WORDS, 1399)).toBe(0);
    expect(wordIndexAtSource(WORDS, 1400)).toBe(-1);
    expect(wordIndexAtSource(WORDS, 3300)).toBe(3);
    expect(wordIndexAtSource(WORDS, 3999)).toBe(4);
    expect(wordIndexAtSource(WORDS, 5000)).toBe(-1);
    expect(wordIndexAtSource([], 10)).toBe(-1);
  });

  test("output time follows cuts and speed changes", () => {
    // 0-2000 at 2x (1000 ms of output), then 3000-5000 at 1x.
    const clips: Clip[] = [
      { id: "a", sourceStart: 0, sourceEnd: 2000, speed: 2 },
      { id: "b", sourceStart: 3000, sourceEnd: 5000, speed: 1 },
    ];
    expect(wordIndexAtOutput(WORDS, clips, 600)).toBe(0); // source 1200
    expect(wordIndexAtOutput(WORDS, clips, 800)).toBe(1); // source 1600
    expect(wordIndexAtOutput(WORDS, clips, 1100)).toBe(2); // source 3100
    expect(wordIndexAtOutput(WORDS, clips, 1500)).toBe(4); // source 3500
    expect(wordIndexAtOutput(WORDS, [], 100)).toBe(-1);
  });

  test("other media, a freeze frame or a reversed clip has no word", () => {
    const range = { sourceStart: 1000, sourceEnd: 2000, speed: 1 };
    const clips: Clip[] = [
      { id: "i", mediaId: "asset-1", ...range },
      { id: "f", freezeAtMs: 1200, ...range },
      { id: "r", reversed: true, ...range },
      { id: "a", ...range },
    ];
    expect(wordIndexAtOutput(WORDS, clips, 200)).toBe(-1);
    expect(wordIndexAtOutput(WORDS, clips, 1200)).toBe(-1);
    expect(wordIndexAtOutput(WORDS, clips, 2200)).toBe(-1);
    expect(wordIndexAtOutput(WORDS, clips, 3200)).toBe(0);
  });
});

describe("kept words and seeking", () => {
  const clips: Clip[] = [
    { id: "a", sourceStart: 0, sourceEnd: 1300, speed: 1 },
    { id: "b", sourceStart: 3100, sourceEnd: 5000, speed: 1 },
  ];

  test("a word is kept when its middle is in the video", () => {
    expect(WORDS.map((item) => isWordKept(item, clips))).toEqual([
      true, // middle 1200
      false, // 1700 is cut
      true, // middle 3100 is the start of clip b
      true,
      true,
    ]);
  });

  test("a click seeks to the word's start, or its middle when the start was cut", () => {
    expect(wordSeekTime(WORDS[0], clips)).toBe(1000);
    expect(wordSeekTime(WORDS[1], clips)).toBeNull();
    // "this" starts at 3000 (cut) but its middle 3100 is output 1300.
    expect(wordSeekTime(WORDS[2], clips)).toBe(1300);
  });
});

describe("selected words to a cut", () => {
  test("from the first word's start to the last word's end, plus half the pauses", () => {
    // "there this": pause before 100 ms (take 50), after 50 ms (take 25).
    expect(selectionToSourceRange(WORDS, 1, 2)).toEqual({
      start: 1500 - 50,
      end: 3200 + 25,
    });
  });

  test("long pauses give at most MAX_GAP_TAKEN_MS each side", () => {
    // "is": 50 ms before, 50 ms after. "Hello there" then "this": 1100 ms after.
    expect(selectionToSourceRange(WORDS, 0, 1)).toEqual({
      start: 1000,
      end: 1900 + MAX_GAP_TAKEN_MS,
    });
  });

  test("the order of the ends does not matter and indexes are clamped", () => {
    expect(selectionToSourceRange(WORDS, 4, 3)).toEqual(
      selectionToSourceRange(WORDS, 3, 4)
    );
    expect(selectionToSourceRange(WORDS, -5, 99)).toEqual({
      start: 1000,
      end: 4000,
    });
    expect(selectionToSourceRange([], 0, 0)).toBeNull();
  });

  test("cutting the selection removes exactly those words from the video", () => {
    const clips: Clip[] = [
      { id: "a", sourceStart: 0, sourceEnd: 5000, speed: 1 },
    ];
    const range = selectionToSourceRange(WORDS, 2, 3);
    expect(range).not.toBeNull();
    const plan = planCuts(clips, range ? [range] : []);
    expect(WORDS.map((item) => isWordKept(item, plan.clips))).toEqual([
      true,
      true,
      false,
      false,
      true,
    ]);
  });
});

describe("words in ranges", () => {
  test("words that overlap a range, touching edges do not count", () => {
    expect([
      ...wordsInRanges(WORDS, [
        { start: 1400, end: 1500 },
        { start: 3300, end: 3410 },
      ]),
    ]).toEqual([3, 4]);
  });
});
