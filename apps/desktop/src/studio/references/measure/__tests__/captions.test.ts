import { describe, expect, test } from "bun:test";
import { findCaptionBand } from "@/studio/references/measure/caption-band";
import { findReveal } from "@/studio/references/measure/caption-reveal";
import {
  findFixedText,
  isFixedLine,
} from "@/studio/references/measure/fixed-text";
import {
  type TextBlock,
  type TextStill,
  textLikeness,
  toBlocks,
} from "@/studio/references/measure/text-lines";
import type { TextBox } from "@/studio/references/text-finder";
import { lineAt } from "./synthetic";

const STILLS = 20;
const DURATION = STILLS * 1000;
const SPEECH = [
  "we start with the camera",
  "then record your screen",
  "every click is shown",
  "nothing leaves this computer",
  "cut the boring pauses",
  "add a title here",
  "pick another background",
  "export in one minute",
  "share it with friends",
  "and that was everything",
];

const stillsOf = (lines: (index: number) => TextBox[]): TextStill[] =>
  Array.from({ length: STILLS }, (_, index) => ({
    frame: { atMs: index * 1000, name: `f_${index}.jpg`, burst: 0 },
    lines: lines(index),
  }));

/** As `read-words.ts` does it: first the fixed text out, then the band. */
const bandOf = (stills: TextStill[]) => {
  const fixed = findFixedText(stills, DURATION);
  return findCaptionBand(
    stills.map(({ frame, lines }) => ({
      frame,
      lines: lines.filter((line) => !isFixedLine(fixed, line)),
    })),
    stills
  );
};

const blockOf = (text: string): TextBlock =>
  toBlocks([lineAt(text, 0.5, 0.85)])[0];

describe("fixed text", () => {
  test("a watermark is fixed, words that change are not", () => {
    const stills = stillsOf((index) => [
      lineAt("ACME STUDIO", 0.85, 0.06, 0.04),
      lineAt(SPEECH[index % SPEECH.length], 0.5, 0.85),
    ]);
    const fixed = findFixedText(stills, DURATION);
    expect(fixed.map((track) => track.words.join(" "))).toEqual([
      "acme studio",
    ]);
  });

  test("small reading mistakes don't make it other words", () => {
    expect(textLikeness("acme studio", "acrne studio")).toBeGreaterThan(0.7);
    const stills = stillsOf((index) => [
      lineAt(index % 2 === 0 ? "ACME STUDIO" : "ACNE STUDI0", 0.85, 0.06),
    ]);
    expect(findFixedText(stills, DURATION)).toHaveLength(1);
  });
});

describe("findCaptionBand", () => {
  test("finds captions next to a watermark", () => {
    const band = bandOf(
      stillsOf((index) => [
        lineAt("ACME STUDIO", 0.85, 0.06, 0.04),
        ...(index % 5 === 4
          ? []
          : [lineAt(SPEECH[index % SPEECH.length], 0.5, 0.85)]),
      ])
    );
    expect(band?.centerY).toBeCloseTo(0.85);
    expect(band?.coverage).toBeCloseTo(0.8);
    expect(band?.confidence).toBeGreaterThan(0.8);
  });

  test("a page that scrolls has no captions", () => {
    const band = bandOf(
      stillsOf((index) =>
        Array.from({ length: 14 }, (_, row) =>
          lineAt(
            `${SPEECH[(row * 3 + index * 7) % SPEECH.length]} ${row + index}`,
            0.5,
            0.08 + row * 0.06,
            0.03
          )
        )
      )
    );
    expect(band).toBeNull();
  });

  test("captions over a page are still found", () => {
    const band = bandOf(
      stillsOf((index) => [
        ...Array.from({ length: 12 }, (_, row) =>
          lineAt(
            SPEECH[(row * 3 + index * 7) % SPEECH.length],
            0.5,
            0.08 + row * 0.055,
            0.025
          )
        ),
        lineAt(SPEECH[index % SPEECH.length], 0.5, 0.88, 0.07),
      ])
    );
    expect(band?.centerY).toBeCloseTo(0.88);
  });

  test("name tags with time in between are no captions", () => {
    const names = ["Anna Berg", "Tom Kowalski", "Mia Chen", "Luis Ortega"];
    const band = bandOf(
      stillsOf((index) =>
        index % 5 < 2 ? [lineAt(names[Math.floor(index / 5)], 0.5, 0.8)] : []
      )
    );
    expect(band).toBeNull();
  });
});

describe("findReveal", () => {
  const spread = SPEECH.map(blockOf);

  test("words that are added build the line up", () => {
    const words = SPEECH[0].split(" ");
    const run = words.map((_, index) =>
      blockOf(words.slice(0, index + 1).join(" "))
    );
    const found = findReveal(spread, [run, run]);
    expect(found.reveal).toBe("build");
    expect(found.confidence).toBeGreaterThan(0.9);
  });

  test("one word at a time", () => {
    const words = SPEECH.flatMap((line) => line.split(" ")).map(blockOf);
    const found = findReveal(words, [words.slice(0, 8)]);
    expect(found.reveal).toBe("word");
    expect(found.wordsPerLine).toBe(1);
  });

  test("whole lines, with a still the finder missed", () => {
    const [first, second] = spread;
    const found = findReveal(spread, [[first, first, null, first, second]]);
    expect(found.reveal).toBe("line");
    expect(found.wordsPerLine).toBe(4);
  });

  test("is less sure without runs", () => {
    expect(findReveal(spread, []).confidence).toBe(0.5);
  });
});
