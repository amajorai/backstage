import { describe, expect, test } from "bun:test";
import {
  buildCaptionCues,
  CAPTION_HOLD_MS,
  CAPTION_PAUSE_MS,
  type CaptionCue,
  cueAt,
  MIN_CAPTION_MS,
} from "@/studio/ai/captions";
import { wrapCaptionText } from "@/studio/lib/compositor-caption";
import type { Clip, TranscriptWord } from "@/studio/types";

const word = (text: string, start: number, end: number): TranscriptWord => ({
  text,
  start,
  end,
});

const ONE_CLIP: Clip[] = [
  { id: "a", sourceStart: 0, sourceEnd: 60_000, speed: 1 },
];

/** Words of 300 ms with 100 ms between them, from `at`. */
const run = (at: number, ...texts: string[]): TranscriptWord[] =>
  texts.map((text, index) =>
    word(text, at + index * 400, at + index * 400 + 300)
  );

describe("caption lines", () => {
  test("a line holds at most maxWordsPerLine words", () => {
    const cues = buildCaptionCues(
      run(0, "one", "two", "three", "four", "five", "six", "seven"),
      ONE_CLIP,
      { maxWordsPerLine: 3 }
    );
    expect(cues.map((cue) => cue.text)).toEqual([
      "one two three",
      "four five six",
      "seven",
    ]);
  });

  test("a pause starts a new line and a sentence end does too", () => {
    const words = [
      ...run(0, "so", "this"),
      ...run(400 + 300 + CAPTION_PAUSE_MS, "works.", "Next", "one"),
    ];
    const cues = buildCaptionCues(words, ONE_CLIP, { maxWordsPerLine: 8 });
    expect(cues.map((cue) => cue.text)).toEqual([
      "so this",
      "works.",
      "Next one",
    ]);
  });

  test("a line ends with its last word plus a short hold, never into the next line", () => {
    const words = [
      ...run(0, "a", "b"), // ends at 700
      ...run(5000, "c"), // far away: full hold
    ];
    const cues = buildCaptionCues(words, ONE_CLIP, { maxWordsPerLine: 2 });
    expect(cues[0]).toEqual({
      text: "a b",
      start: 0,
      end: 700 + CAPTION_HOLD_MS,
    });
    expect(cues[1].end).toBe(5300 + CAPTION_HOLD_MS);

    const tight = buildCaptionCues(run(0, "a", "b", "c"), ONE_CLIP, {
      maxWordsPerLine: 1,
    });
    // Each word is followed 100 ms later by the next line.
    expect(tight.map((cue) => [cue.start, cue.end])).toEqual([
      [0, 400],
      [400, 800],
      [800, 800 + Math.max(300 + CAPTION_HOLD_MS, MIN_CAPTION_MS)],
    ]);
  });

  test("a short single word still shows for the minimum time", () => {
    const cues = buildCaptionCues([word("ok", 1000, 1050)], ONE_CLIP, {
      maxWordsPerLine: 4,
    });
    expect(cues[0].end - cues[0].start).toBe(
      Math.max(50 + CAPTION_HOLD_MS, MIN_CAPTION_MS)
    );
  });

  test("overlapping engine word times never make overlapping lines", () => {
    const cues = buildCaptionCues(
      [word("a", 0, 900), word("b", 500, 800)],
      ONE_CLIP,
      { maxWordsPerLine: 1 }
    );
    expect(cues[0].end).toBeLessThanOrEqual(cues[1].start);
  });
});

describe("captions after edits", () => {
  test("cut words are left out and times are output times", () => {
    const words = run(0, "keep", "cut", "keep2", "fast");
    // Keep 0-350 ("keep"), cut 350-800 ("cut"), keep 800-2000 at 2x.
    const clips: Clip[] = [
      { id: "a", sourceStart: 0, sourceEnd: 350, speed: 1 },
      { id: "b", sourceStart: 800, sourceEnd: 2000, speed: 2 },
    ];
    const cues = buildCaptionCues(words, clips, { maxWordsPerLine: 8 });
    expect(cues.map((cue) => cue.text)).toEqual(["keep keep2 fast"]);
    // "keep" 0..300, "keep2" source 800..1100 -> output 350..500,
    // "fast" source 1200..1500 -> output 550..700. The hold stops where
    // the video ends: 350 + 1200 / 2 = 950.
    expect(cues[0].start).toBe(0);
    expect(cues[0].end).toBe(Math.min(700 + CAPTION_HOLD_MS, 950));
  });

  test("a cut that joins two distant moments is not a pause", () => {
    const words = [...run(0, "before"), ...run(10_000, "after")];
    const clips: Clip[] = [
      { id: "a", sourceStart: 0, sourceEnd: 300, speed: 1 },
      { id: "b", sourceStart: 10_000, sourceEnd: 10_300, speed: 1 },
    ];
    const cues = buildCaptionCues(words, clips, { maxWordsPerLine: 8 });
    expect(cues.map((cue) => cue.text)).toEqual(["before after"]);
    expect(cues[0].start).toBe(0);
  });

  test("maxWordsPerLine is clamped to a sane range", () => {
    const words = run(0, "a", "b", "c");
    expect(
      buildCaptionCues(words, ONE_CLIP, { maxWordsPerLine: 0 })
    ).toHaveLength(3);
    expect(
      buildCaptionCues(words, ONE_CLIP, { maxWordsPerLine: 99 })
    ).toHaveLength(1);
    expect(buildCaptionCues([], ONE_CLIP, { maxWordsPerLine: 3 })).toEqual([]);
  });
});

describe("cue at a time", () => {
  const cues: CaptionCue[] = [
    { text: "a", start: 0, end: 1000 },
    { text: "b", start: 1000, end: 1500 },
    { text: "c", start: 4000, end: 5000 },
  ];

  test("start inclusive, end exclusive, nothing in gaps", () => {
    expect(cueAt(cues, 0)?.text).toBe("a");
    expect(cueAt(cues, 999)?.text).toBe("a");
    expect(cueAt(cues, 1000)?.text).toBe("b");
    expect(cueAt(cues, 1500)).toBeNull();
    expect(cueAt(cues, 4999)?.text).toBe("c");
    expect(cueAt(cues, 5000)).toBeNull();
    expect(cueAt(cues, -1)).toBeNull();
    expect(cueAt([], 10)).toBeNull();
  });
});

describe("caption wrapping in the compositor", () => {
  // Every character is 10 px wide.
  const measure = (line: string) => line.length * 10;

  test("a line that fits stays one line", () => {
    expect(wrapCaptionText("hello there", 200, measure)).toEqual([
      "hello there",
    ]);
  });

  test("a line too wide breaks between words, never inside one", () => {
    expect(wrapCaptionText("one two three four", 100, measure)).toEqual([
      "one two",
      "three four",
    ]);
    // A single word wider than the line still shows, alone.
    expect(wrapCaptionText("extraordinarily ok", 100, measure)).toEqual([
      "extraordinarily",
      "ok",
    ]);
  });

  test("extra spaces are ignored and empty text gives no lines", () => {
    expect(wrapCaptionText("  a   b  ", 100, measure)).toEqual(["a b"]);
    expect(wrapCaptionText("   ", 100, measure)).toEqual([]);
  });
});
