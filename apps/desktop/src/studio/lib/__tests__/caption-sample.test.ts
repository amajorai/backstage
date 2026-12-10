import { describe, expect, test } from "bun:test";
import {
  SAMPLE_GAP_MS,
  sampleCue,
  sampleFrameAt,
  sampleLoopMs,
  stillSampleFrame,
} from "@/studio/lib/caption-sample";
import { activeWordIndex } from "@/studio/lib/caption-layout";

const WORDS = ["Make", "every", "word", "pop"];

describe("caption style samples", () => {
  test("the sample line says one word every gap, from 0", () => {
    const cue = sampleCue(WORDS);
    expect(cue.text).toBe("Make every word pop");
    expect(cue.words.map((word) => word.start)).toEqual([
      0,
      SAMPLE_GAP_MS,
      SAMPLE_GAP_MS * 2,
      SAMPLE_GAP_MS * 3,
    ]);
    expect(cue.end).toBeGreaterThan(cue.words[3].end);
  });

  test("the animation loops with a blank pause after the line", () => {
    const cue = sampleCue(WORDS);
    const loop = sampleLoopMs(cue);
    expect(sampleFrameAt(cue, 100)).toEqual({ cue, timeMs: 100 });
    expect(sampleFrameAt(cue, cue.end)).toBeNull();
    expect(sampleFrameAt(cue, loop + 100)).toEqual({ cue, timeMs: 100 });
  });

  test("the still picture is settled, mid line, or on the last word alone", () => {
    const line = stillSampleFrame(WORDS, "build");
    expect(activeWordIndex(line.cue.words, line.timeMs)).toBe(2);
    // Every entrance (800 ms at most) has finished by then.
    expect(line.timeMs - line.cue.words[2].start).toBeGreaterThanOrEqual(800);
    const one = stillSampleFrame(WORDS, "word");
    expect(activeWordIndex(one.cue.words, one.timeMs)).toBe(3);
    expect(one.timeMs).toBeLessThan(one.cue.end);
  });
});
