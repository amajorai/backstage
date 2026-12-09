import { describe, expect, test } from "bun:test";
import {
  isSelectionKey,
  LINE_WORDS,
  moveSelection,
  PARAGRAPH_MAX_WORDS,
  PARAGRAPH_MIN_WORDS,
  PARAGRAPH_PAUSE_MS,
  selectAll,
  selectionBounds,
  transcriptParagraphs,
} from "@/studio/ai/transcript-view";
import type { TranscriptWord } from "@/studio/types";

/** `count` words of 200 ms, 100 ms apart, from `at`. */
const run = (count: number, at = 0, text = "word"): TranscriptWord[] =>
  Array.from({ length: count }, (_, index) => ({
    text,
    start: at + index * 300,
    end: at + index * 300 + 200,
  }));

describe("selection bounds", () => {
  test("first and last whichever way the selection went", () => {
    expect(selectionBounds({ anchor: 5, focus: 2 })).toEqual([2, 5]);
    expect(selectionBounds({ anchor: 1, focus: 1 })).toEqual([1, 1]);
    expect(selectionBounds(null)).toBeNull();
  });
});

describe("paragraphs", () => {
  test("a long pause starts a paragraph", () => {
    const words = [...run(3), ...run(2, 900 + PARAGRAPH_PAUSE_MS)];
    expect(transcriptParagraphs(words)).toEqual([
      [0, 2],
      [3, 4],
    ]);
  });

  test("a sentence ends a paragraph only once it is long enough", () => {
    const words = run(PARAGRAPH_MIN_WORDS + 10);
    words[4] = { ...words[4], text: "short." };
    words[PARAGRAPH_MIN_WORDS + 2] = {
      ...words[PARAGRAPH_MIN_WORDS + 2],
      text: 'end."',
    };
    expect(transcriptParagraphs(words)).toEqual([
      [0, PARAGRAPH_MIN_WORDS + 2],
      [PARAGRAPH_MIN_WORDS + 3, PARAGRAPH_MIN_WORDS + 9],
    ]);
  });

  test("no paragraph is longer than the limit and every word is in one", () => {
    const words = run(PARAGRAPH_MAX_WORDS * 2 + 5);
    const paragraphs = transcriptParagraphs(words);
    expect(paragraphs).toEqual([
      [0, PARAGRAPH_MAX_WORDS - 1],
      [PARAGRAPH_MAX_WORDS, PARAGRAPH_MAX_WORDS * 2 - 1],
      [PARAGRAPH_MAX_WORDS * 2, PARAGRAPH_MAX_WORDS * 2 + 4],
    ]);
    expect(transcriptParagraphs([])).toEqual([]);
  });
});

describe("keyboard selection", () => {
  test("the first key selects the first word, End the last", () => {
    expect(moveSelection(null, "ArrowRight", false, 10)).toEqual({
      anchor: 0,
      focus: 0,
    });
    expect(moveSelection(null, "End", true, 10)).toEqual({
      anchor: 9,
      focus: 9,
    });
    expect(moveSelection(null, "ArrowRight", false, 0)).toBeNull();
  });

  test("arrows move by a word or a line and stop at the ends", () => {
    const at = (focus: number) => ({ anchor: focus, focus });
    expect(moveSelection(at(3), "ArrowRight", false, 10)).toEqual(at(4));
    expect(moveSelection(at(3), "ArrowLeft", false, 10)).toEqual(at(2));
    expect(moveSelection(at(0), "ArrowLeft", false, 10)).toEqual(at(0));
    expect(moveSelection(at(1), "ArrowDown", false, 20)).toEqual(
      at(1 + LINE_WORDS)
    );
    expect(moveSelection(at(1), "ArrowUp", false, 20)).toEqual(at(0));
    expect(moveSelection(at(5), "Home", false, 20)).toEqual(at(0));
    expect(moveSelection(at(5), "End", false, 20)).toEqual(at(19));
  });

  test("Shift keeps the anchor and moves the end", () => {
    expect(
      moveSelection({ anchor: 3, focus: 4 }, "ArrowRight", true, 10)
    ).toEqual({ anchor: 3, focus: 5 });
    expect(moveSelection({ anchor: 3, focus: 3 }, "Home", true, 10)).toEqual({
      anchor: 3,
      focus: 0,
    });
  });

  test("only the selection keys are selection keys", () => {
    expect(isSelectionKey("ArrowLeft")).toBe(true);
    expect(isSelectionKey("End")).toBe(true);
    expect(isSelectionKey("a")).toBe(false);
    expect(isSelectionKey("toString")).toBe(false);
  });

  test("select all", () => {
    expect(selectAll(4)).toEqual({ anchor: 0, focus: 3 });
    expect(selectAll(0)).toBeNull();
  });
});
