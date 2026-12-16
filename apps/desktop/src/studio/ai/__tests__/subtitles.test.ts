import { describe, expect, test } from "bun:test";
import {
  formatSrt,
  formatTimestamp,
  formatVtt,
  type SubtitleCue,
} from "@/studio/ai/subtitles";

describe("timestamps", () => {
  test("hours, minutes, seconds and milliseconds, zero padded", () => {
    expect(formatTimestamp(0, ",")).toBe("00:00:00,000");
    expect(formatTimestamp(1234, ".")).toBe("00:00:01.234");
    expect(formatTimestamp(61_005, ",")).toBe("00:01:01,005");
    expect(formatTimestamp(3_600_000, ".")).toBe("01:00:00.000");
    expect(formatTimestamp(3_599_999, ".")).toBe("00:59:59.999");
  });

  test("rounding carries into the next second, minute and hour", () => {
    expect(formatTimestamp(59_999.6, ",")).toBe("00:01:00,000");
    expect(formatTimestamp(3_599_999.5, ",")).toBe("01:00:00,000");
    expect(formatTimestamp(999.4, ",")).toBe("00:00:00,999");
  });

  test("long videos go past 99 hours, bad values become zero", () => {
    expect(formatTimestamp(100 * 3_600_000 + 1, ".")).toBe("100:00:00.001");
    expect(formatTimestamp(-50, ",")).toBe("00:00:00,000");
    expect(formatTimestamp(Number.NaN, ",")).toBe("00:00:00,000");
  });
});

const NO_ARROW = /^a -+ b$/;

const CUES: SubtitleCue[] = [
  { text: "Hello there", start: 500, end: 1800 },
  { text: "Tom & Jerry <3", start: 3_599_500, end: 3_601_250 },
];

describe("SRT", () => {
  test("numbered cues with comma timestamps, blank line between cues", () => {
    expect(formatSrt(CUES)).toBe(
      "1\n00:00:00,500 --> 00:00:01,800\nHello there\n\n2\n00:59:59,500 --> 01:00:01,250\nTom & Jerry <3\n"
    );
  });

  test("text cannot break the file: no line breaks, no arrows", () => {
    const srt = formatSrt([
      { text: "line one\n\nline two --> three", start: 0, end: 1000 },
    ]);
    expect(srt).toBe(
      "1\n00:00:00,000 --> 00:00:01,000\nline one line two -- three\n"
    );
  });

  test("no arrow is left when removing one makes another", () => {
    for (const text of [
      "a --->> b",
      "a -->-> b",
      "a -->>> b",
      "a --->-->> b",
    ]) {
      const line = formatSrt([{ text, start: 0, end: 1000 }]).split("\n")[2];
      expect(line).toMatch(NO_ARROW);
    }
  });

  test("empty and zero-length cues are skipped and numbering stays continuous", () => {
    const srt = formatSrt([
      { text: "  ", start: 0, end: 500 },
      { text: "a", start: 600, end: 600 },
      { text: "b", start: 700, end: 900 },
    ]);
    expect(srt).toBe("1\n00:00:00,700 --> 00:00:00,900\nb\n");
    expect(formatSrt([])).toBe("");
  });
});

describe("WebVTT", () => {
  test("header, dot timestamps and escaped markup", () => {
    expect(formatVtt(CUES)).toBe(
      "WEBVTT\n\n00:00:00.500 --> 00:00:01.800\nHello there\n\n00:59:59.500 --> 01:00:01.250\nTom &amp; Jerry &lt;3\n"
    );
  });

  test("an arrow in the text is defused before escaping", () => {
    expect(formatVtt([{ text: "a --> b", start: 0, end: 10 }])).toBe(
      "WEBVTT\n\n00:00:00.000 --> 00:00:00.010\na -- b\n"
    );
  });

  test("no cues is still a valid file", () => {
    expect(formatVtt([])).toBe("WEBVTT\n");
  });
});
