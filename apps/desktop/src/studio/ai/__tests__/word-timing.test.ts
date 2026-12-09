import { describe, expect, test } from "bun:test";
import { planCuts } from "@/studio/ai/cut-plan";
import { isWordKept } from "@/studio/ai/transcript";
import {
  footageIndex,
  keptWordFlags,
  wordOutputSpans,
} from "@/studio/ai/word-timing";
import type { Clip, TranscriptWord } from "@/studio/types";

const word = (text: string, start: number, end: number): TranscriptWord => ({
  text,
  start,
  end,
});

const clip = (
  id: string,
  sourceStart: number,
  sourceEnd: number,
  speed = 1
): Clip => ({ id, sourceStart, sourceEnd, speed });

const spans = (clips: Clip[], target: TranscriptWord) =>
  wordOutputSpans(footageIndex(clips), target);

describe("word output spans", () => {
  test("cuts and speed changes move a word, a cut word has no span", () => {
    const clips = [clip("a", 0, 2000, 2), clip("b", 3000, 5000)];
    expect(spans(clips, word("x", 1000, 1400))).toEqual([
      { start: 500, end: 700 },
    ]);
    expect(spans(clips, word("cut", 2100, 2600))).toEqual([]);
    expect(spans(clips, word("y", 3100, 3300))).toEqual([
      { start: 1100, end: 1300 },
    ]);
  });

  test("after a reorder a word plays where its clip went", () => {
    const clips = [clip("b", 3000, 5000), clip("a", 0, 2000)];
    expect(spans(clips, word("x", 1000, 1400))).toEqual([
      { start: 3000, end: 3400 },
    ]);
    expect(spans(clips, word("y", 3100, 3300))).toEqual([
      { start: 100, end: 300 },
    ]);
  });

  test("a moment used twice plays twice", () => {
    const clips = [clip("a", 0, 2000), clip("again", 0, 2000)];
    expect(spans(clips, word("x", 1000, 1400))).toEqual([
      { start: 1000, end: 1400 },
      { start: 3000, end: 3400 },
    ]);
  });

  test("a split inside a word does not break it", () => {
    const clips = [clip("a", 0, 1200), clip("b", 1200, 3000)];
    expect(spans(clips, word("x", 1000, 1400))).toEqual([
      { start: 1000, end: 1400 },
    ]);
  });

  test("a word cut in part keeps only the part that plays", () => {
    const clips = [clip("a", 0, 1200), clip("b", 1300, 3000)];
    expect(spans(clips, word("x", 1000, 1400))).toEqual([
      { start: 1000, end: 1200 },
    ]);
  });

  test("other media, freeze frames and reversed clips have no words", () => {
    const clips: Clip[] = [
      { ...clip("image", 0, 1000), mediaId: "asset-1" },
      { ...clip("freeze", 1000, 1500), freezeAtMs: 1200 },
      { ...clip("back", 1000, 1500), reversed: true },
      clip("a", 1000, 2000),
    ];
    expect(spans(clips, word("x", 1100, 1300))).toEqual([
      { start: 2100, end: 2300 },
    ]);
    expect(keptWordFlags([word("y", 100, 300)], clips)).toEqual([false]);
  });
});

describe("kept word flags", () => {
  test("match the per-word check on a long transcript with many cuts", () => {
    // 30 minutes of speech: 4500 words of 250 ms, 150 ms apart.
    const words = Array.from({ length: 4500 }, (_, index) =>
      word(`w${index}`, index * 400, index * 400 + 250)
    );
    const cuts = Array.from({ length: 300 }, (_, index) => ({
      start: index * 6000 + 1000,
      end: index * 6000 + 1700,
    }));
    const { clips } = planCuts([clip("a", 0, 1_800_000)], cuts, () =>
      crypto.randomUUID()
    );
    const flags = keptWordFlags(words, clips);
    expect(flags).toEqual(words.map((item) => isWordKept(item, clips)));
    // One word's middle falls in each cut.
    expect(flags.filter((kept) => !kept)).toHaveLength(300);
  });

  test("no clips: nothing is kept", () => {
    expect(keptWordFlags([word("x", 0, 100)], [])).toEqual([false]);
  });
});
