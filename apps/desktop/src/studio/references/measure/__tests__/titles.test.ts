import { describe, expect, test } from "bun:test";
import {
  type TextStill,
  toBlocks,
} from "@/studio/references/measure/text-lines";
import type { TextLook } from "@/studio/references/measure/text-look";
import { stayOf, trackTitles } from "@/studio/references/measure/title-track";
import {
  measureTitles,
  type TitleCandidate,
} from "@/studio/references/measure/titles";
import type { TextBox } from "@/studio/references/text-finder";
import { lineAt } from "./synthetic";

const frameAt = (index: number) => ({
  atMs: index * 1000,
  name: `f_${index}.jpg`,
  burst: 0,
});

const stillsOf = (lines: (index: number) => TextBox[]): TextStill[] =>
  Array.from({ length: 10 }, (_, index) => ({
    frame: frameAt(index),
    lines: lines(index),
  }));

const TAG = [
  lineAt("Anna Berg", 0.3, 0.78, 0.05),
  lineAt("Product designer", 0.3, 0.84, 0.035),
];

describe("trackTitles", () => {
  test("a name and a job are one title, also when one still is missed", () => {
    const tracks = trackTitles(
      stillsOf((index) => ([3, 5, 6].includes(index) ? TAG : [])),
      1
    );
    expect(tracks).toHaveLength(1);
    expect([tracks[0].first, tracks[0].last]).toEqual([3, 6]);
    expect(tracks[0].block.lines).toHaveLength(2);
    expect(tracks[0].around).toBe(0);
  });

  test("the lines of a page are no titles, big words over it are", () => {
    const rows = Array.from({ length: 10 }, (_, row) =>
      lineAt(`row number ${row} of the page`, 0.5, 0.3 + row * 0.07, 0.036)
    );
    const tracks = trackTitles(
      stillsOf(() => [lineAt("THREE TIPS", 0.5, 0.15, 0.12), ...rows]),
      1
    );
    expect(tracks.map((track) => track.block.words)).toEqual([
      ["three", "tips"],
    ]);
  });
});

describe("stayOf", () => {
  const checks = (present: readonly number[]) =>
    Array.from({ length: 10 }, (_, index) => ({
      atMs: index * 1000,
      present: present.includes(index),
    }));

  test("goes half of the way to the stills without it", () => {
    expect(stayOf(checks([3, 4, 5]), 4000, 10_000)).toEqual({
      times: [3000, 4000, 5000],
      durationMs: 3000,
    });
  });

  test("goes on to the end of the video", () => {
    expect(stayOf(checks([8, 9]), 8000, 10_000).durationMs).toBe(2500);
  });

  test("the same words later on are another title", () => {
    expect(stayOf(checks([1, 2, 7]), 1000, 10_000).times).toEqual([1000, 2000]);
  });
});

const LOOK: TextLook = {
  textColour: [255, 255, 255],
  size: 0.08,
  uppercase: true,
  bold: true,
  stroke: null,
  plate: null,
  highlight: null,
  confidence: 1,
};

const candidate = (
  fromMs: number,
  change: Partial<TitleCandidate> = {},
  around = 0
): TitleCandidate => ({
  track: {
    block: toBlocks([lineAt("THREE TIPS", 0.5, 0.3, 0.09)])[0],
    first: 0,
    last: 2,
    around,
  },
  stay: {
    times: [fromMs, fromMs + 1000, fromMs + 2000],
    durationMs: 3000,
  },
  look: LOOK,
  moves: true,
  ...change,
});

describe("measureTitles", () => {
  const frames = Array.from({ length: 30 }, (_, index) => frameAt(index));

  test("gives the titles in time order with their stills", () => {
    const titles = measureTitles(
      [candidate(12_000), candidate(1000, { look: { ...LOOK, size: 0.05 } })],
      frames
    );
    expect(titles.map((title) => title.value.opening)).toEqual([true, false]);
    expect(titles[0].moments[0]).toEqual({ atMs: 1000, frame: "f_1.jpg" });
    expect(titles[1].value).toMatchObject({
      size: 0.08,
      durationMs: 3000,
      textColor: "#ffffff",
      plateColor: null,
    });
    expect(titles[1].confidence).toBeGreaterThan(titles[0].confidence);
  });

  test("words on a picture that does not move are part of it", () => {
    expect(
      measureTitles([candidate(12_000, { moves: false }, 5)], frames)
    ).toEqual([]);
  });

  test("a card on its own is a title, moving or not", () => {
    const card = candidate(0, { moves: false });
    expect(measureTitles([card], frames)).toHaveLength(1);
  });

  test("leaves out what stays too long, too short or can't be read", () => {
    const { times } = candidate(8000).stay;
    const wrong = [
      candidate(8000, { stay: { times, durationMs: 20_000 } }),
      candidate(8000, { stay: { times, durationMs: 300 } }),
      candidate(8000, { stay: { times: [8000], durationMs: 2000 } }),
      candidate(8000, { look: null }),
    ];
    expect(measureTitles(wrong, frames)).toEqual([]);
  });
});
