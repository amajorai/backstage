import { describe, expect, test } from "bun:test";
import type { CaptionCue } from "@/studio/ai/captions";
import {
  activeWordIndex,
  type CaptionLayoutStyle,
  captionFontSize,
  layoutCaption,
  wrapWords,
} from "@/studio/lib/caption-layout";
import { DEFAULT_CAPTION_SETTINGS } from "@/studio/types";

// Every character is 10 px wide, a space too; the output is 1000 px square,
// so the classic size (5%) is a 50 px font.
const measure = (text: string) => text.length * 10;
const SIZE = 1000;

const CUE: CaptionCue = {
  text: "one two three",
  start: 0,
  end: 1500,
  words: [
    { text: "one", start: 0, end: 300 },
    { text: "two", start: 400, end: 700 },
    { text: "three", start: 800, end: 1100 },
  ],
};

const style = (
  changes: Partial<CaptionLayoutStyle> = {}
): CaptionLayoutStyle => ({ ...DEFAULT_CAPTION_SETTINGS, ...changes });

const layoutAt = (timeMs: number, changes: Partial<CaptionLayoutStyle> = {}) =>
  layoutCaption({ cue: CUE, timeMs }, style(changes), SIZE, SIZE, measure);

describe("wrapWords", () => {
  test("words that fit stay on one line", () => {
    expect(wrapWords([30, 30, 50], 10, 200)).toEqual([[0, 1, 2]]);
  });

  test("a line too wide breaks between words; a long word stands alone", () => {
    expect(wrapWords([30, 30, 50, 20], 10, 80)).toEqual([
      [0, 1],
      [2, 3],
    ]);
    expect(wrapWords([150, 20], 10, 100)).toEqual([[0], [1]]);
    expect(wrapWords([], 10, 100)).toEqual([]);
  });
});

describe("activeWordIndex", () => {
  test("the last word that has started, the first before any", () => {
    expect(activeWordIndex(CUE.words, -50)).toBe(0);
    expect(activeWordIndex(CUE.words, 0)).toBe(0);
    expect(activeWordIndex(CUE.words, 650)).toBe(1);
    expect(activeWordIndex(CUE.words, 5000)).toBe(2);
  });
});

describe("captionFontSize", () => {
  test("a share of the short side, within the size limits, at least 8 px", () => {
    expect(captionFontSize(0.05, 1920, 1080)).toBeCloseTo(54);
    expect(captionFontSize(0.5, 1000, 1000)).toBe(120);
    expect(captionFontSize(0.05, 50, 50)).toBe(8);
  });
});

describe("layoutCaption", () => {
  test("whole line: every word, centred, with its state", () => {
    const layout = layoutAt(500);
    expect(layout.fontSize).toBeCloseTo(50);
    expect(layout.words.map((word) => [word.text, word.state])).toEqual([
      ["one", "spoken"],
      ["two", "active"],
      ["three", "upcoming"],
    ]);
    // 30 + 10 + 30 + 10 + 50 = 130 px, centred in 1000.
    expect(layout.words.map((word) => word.centerX)).toEqual([450, 490, 540]);
    expect(layout.words.every((word) => word.progress === 1)).toBe(true);
  });

  test("word by word keeps the words said so far and hides the rest", () => {
    expect(layoutAt(500, { reveal: "build" }).words.map((w) => w.text)).toEqual(
      ["one", "two"]
    );
    expect(layoutAt(100, { reveal: "build" }).words.map((w) => w.text)).toEqual(
      ["one"]
    );
  });

  test("one word shows only the word being said, in the middle", () => {
    const layout = layoutAt(900, { reveal: "word", uppercase: true });
    expect(layout.words).toHaveLength(1);
    expect(layout.words[0]).toMatchObject({ text: "THREE", centerX: 500 });
  });

  test("each word's entrance runs from its own start; the line's from the line start", () => {
    const build = layoutAt(500, {
      reveal: "build",
      entrance: "pop",
      entranceMs: 200,
    });
    expect(build.words.map((word) => word.progress)).toEqual([1, 0.5]);
    const line = layoutAt(50, { entrance: "fade", entranceMs: 200 });
    expect(line.words.map((word) => word.progress)).toEqual([0.25, 0.25, 0.25]);
  });

  test("the spoken word grows by the active scale and pushes its neighbours", () => {
    const layout = layoutAt(500, { activeScale: 1.5 });
    expect(layout.words.map((word) => word.scale)).toEqual([1, 1.5, 1]);
    // 30 + 10 + 45 + 10 + 50 = 145 px.
    expect(layout.words[0].centerX).toBe(500 - 145 / 2 + 15);
  });

  test("line breaks come from the whole line and never move while it plays", () => {
    const narrow = (timeMs: number) =>
      layoutCaption(
        { cue: CUE, timeMs },
        style({ reveal: "build", size: 0.1 }),
        150,
        400,
        measure
      );
    const early = narrow(500);
    const late = narrow(900);
    // "three" wraps onto a line of its own from the start.
    expect(early.words.map((word) => word.centerY)).toEqual(
      late.words.slice(0, 2).map((word) => word.centerY)
    );
    expect(late.words[2].centerY).toBeGreaterThan(late.words[0].centerY);
  });

  test("the plate holds the visible words, and is gone with no opacity", () => {
    const layout = layoutAt(500);
    const plate = layout.plate;
    expect(plate).not.toBeNull();
    if (plate) {
      expect(plate.x).toBeLessThan(450 - 15);
      expect(plate.x + plate.width).toBeGreaterThan(540 + 25);
    }
    expect(layoutAt(500, { plateOpacity: 0 }).plate).toBeNull();
  });

  test("bottom sits above the margin, top below it, middle in the centre", () => {
    const y = (position: CaptionLayoutStyle["position"]) =>
      layoutAt(500, { position }).words[0].centerY;
    expect(y("top")).toBeLessThan(y("middle"));
    expect(y("middle")).toBeCloseTo(500);
    expect(y("bottom")).toBeGreaterThan(y("middle"));
    expect(y("bottom")).toBeLessThan(SIZE);
  });

  test("a line without words lays out nothing", () => {
    const empty = layoutCaption(
      { cue: { ...CUE, words: [] }, timeMs: 0 },
      style(),
      SIZE,
      SIZE,
      measure
    );
    expect(empty.words).toEqual([]);
    expect(empty.plate).toBeNull();
  });
});
