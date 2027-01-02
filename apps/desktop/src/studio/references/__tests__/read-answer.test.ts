import { describe, expect, test } from "bun:test";
import { geminiAnswer } from "@/studio/references/__tests__/samples";
import { readWatchAnswer } from "@/studio/references/links/read-answer";

const MINUTE_MS = 60_000;

describe("Gemini's answer", () => {
  test("becomes a measurement, less sure than a measured one", () => {
    const found = readWatchAnswer(geminiAnswer(), MINUTE_MS);
    expect(found.durationMs).toBe(MINUTE_MS);
    expect(found.sound).toBeNull();
    expect(found.pace).toMatchObject({
      value: {
        cutsPerMinute: 11,
        medianShotMs: 4000,
        hookCuts: 2,
        longestSilenceMs: null,
      },
      confidence: 0.5,
      moments: [{ atMs: 3000 }, { atMs: 10_000 }],
    });
    expect(found.captions).toMatchObject({
      value: {
        position: "bottom",
        reveal: "word",
        textColor: "#ffffff",
        highlightColor: "#ffcc00",
        plateColor: null,
        coverage: 0.9,
      },
      confidence: 0.6,
    });
    expect(found.titles).toMatchObject([
      { value: { durationMs: 3000, opening: true }, confidence: 0.5 },
    ]);
    expect(found.layout).toMatchObject({
      value: { aspect: "9:16", padding: 0, camera: null },
    });
    expect(found.colour?.confidence).toBe(0.3);
  });

  test("has moments without stills", () => {
    const found = readWatchAnswer(geminiAnswer(), MINUTE_MS);
    for (const part of [found.pace, found.captions, ...found.titles]) {
      expect(part?.moments.every(({ frame }) => frame === undefined)).toBe(
        true
      );
    }
  });

  test("a part with a bad value is left out whole", () => {
    const good = geminiAnswer();
    const bad: [string, unknown, string][] = [
      ["captions", { ...good.captions, textColor: "white" }, "captions"],
      ["captions", { ...good.captions, wordsPerLine: 2.5 }, "captions"],
      ["captions", { ...good.captions, sure: "very" }, "captions"],
      ["captions", { ...good.captions, examples: ["09:00"] }, "captions"],
      ["cuts", { ...good.cuts, inFirstFiveSeconds: 40 }, "pace"],
      // Eleven cuts a minute and shots of 40 seconds do not go together.
      ["cuts", { ...good.cuts, typicalShotSeconds: 40 }, "pace"],
      ["layout", { ...good.layout, shape: "toString" }, "layout"],
      // A border of one colour, but no colour.
      [
        "layout",
        { ...good.layout, border: "thick", borderFill: "one-colour" },
        "layout",
      ],
      ["colours", "warm", "colour"],
    ];
    for (const [key, value, part] of bad) {
      const found = readWatchAnswer({ ...good, [key]: value }, MINUTE_MS);
      expect(found[part as "pace"]).toBeNull();
    }
    const titles = readWatchAnswer(
      {
        ...good,
        titles: [{ ...good.titles[0], end: "00:00" }, good.titles[0], 7],
      },
      MINUTE_MS
    ).titles;
    expect(titles).toHaveLength(1);
  });

  test("captions that are not there are no captions", () => {
    const answer = geminiAnswer();
    answer.captions.shown = false;
    expect(readWatchAnswer(answer, MINUTE_MS).captions).toBeNull();
  });

  test("is refused when it is about another video or none", () => {
    const refused: [unknown, string][] = [
      ["a text", "could not be read"],
      [{ ...geminiAnswer(), watched: false }, "could not see"],
      [{ ...geminiAnswer(), videoLength: "soon" }, "could not be read"],
      [{ ...geminiAnswer(), videoLength: "07:00" }, "does not fit"],
      [{ watched: true, videoLength: "01:00" }, "nothing clear"],
    ];
    for (const [answer, message] of refused) {
      expect(() => readWatchAnswer(answer, MINUTE_MS)).toThrow(message);
    }
  });

  test("takes the length Gemini saw when YouTube gave none", () => {
    expect(readWatchAnswer(geminiAnswer(), undefined).durationMs).toBe(
      MINUTE_MS
    );
  });
});
