import { describe, expect, test } from "bun:test";
import { scanLine } from "@/studio/references/measure/line-scan";
import type { Rgb } from "@/studio/references/measure/pixels";
import {
  isUppercase,
  readLook,
  type TextLook,
} from "@/studio/references/measure/text-look";
import { markTitle, showsMark } from "@/studio/references/measure/title-mark";
import {
  createImage,
  drawWords,
  HEIGHT,
  hexDistance,
  scene,
  type Words,
} from "./synthetic";

const WHITE: Rgb = [255, 255, 255];
const YELLOW: Rgb = [255, 214, 0];
const BLACK: Rgb = [0, 0, 0];
const BLUE: Rgb = [30, 80, 250];
const FREE = { above: true, below: true };
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

type Style = Omit<Words, "text" | "x" | "y">;

const PLAIN: Style = { em: 26, colour: WHITE };

/** The look read from the same style over eight pictures. */
const lookOf = (
  style: Style,
  { text = "HOLD THE LINE", markEach = false } = {}
): TextLook | null =>
  readLook(
    SEEDS.map((seed) => {
      const image = createImage(scene(seed));
      // The word being said is another one in each picture.
      const mark =
        style.mark && markEach ? { ...style.mark, word: seed % 3 } : style.mark;
      const words = { ...style, mark, text, x: 0.5, y: 0.8 };
      return scanLine(image, drawWords(image, words), FREE);
    }),
    [text]
  );

const distance = (a: Rgb | undefined | null, b: Rgb): number =>
  a ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : 999;

const sizeError = (look: TextLook | null, em: number): number =>
  Math.abs(((look?.size ?? 0) * HEIGHT) / em - 1);

describe("readLook", () => {
  test("plain letters have nothing around them", () => {
    const look = lookOf(PLAIN);
    expect(distance(look?.textColour, WHITE)).toBeLessThan(20);
    expect(sizeError(look, 26)).toBeLessThan(0.12);
    expect(look?.bold).toBe(false);
    expect(look?.uppercase).toBe(true);
    expect(look?.stroke).toBeNull();
    expect(look?.plate).toBeNull();
    expect(look?.highlight).toBeNull();
  });

  test("measures small letters as the font size, not their own height", () => {
    const text = "hold the light";
    const look = lookOf({ ...PLAIN, em: 34 }, { text });
    expect(sizeError(look, 34)).toBeLessThan(0.12);
    expect(look?.uppercase).toBe(false);
  });

  test("tells an outline from the letters inside it", () => {
    const look = lookOf({ em: 28, colour: YELLOW, bold: true, outline: BLACK });
    expect(distance(look?.textColour, YELLOW)).toBeLessThan(30);
    expect(distance(look?.stroke, BLACK)).toBeLessThan(40);
    expect(look?.bold).toBe(true);
    expect(look?.plate).toBeNull();
    expect(sizeError(look, 28)).toBeLessThan(0.12);
  });

  test("reads a plate that lets the picture through", () => {
    const plate = { colour: BLACK, opacity: 0.6 };
    const look = lookOf({ ...PLAIN, plate });
    expect(distance(look?.plate?.colour, BLACK)).toBeLessThan(40);
    expect(Math.abs((look?.plate?.opacity ?? 0) - 0.6)).toBeLessThan(0.2);
    expect(look?.stroke).toBeNull();
  });

  test("reads a full plate", () => {
    const plate = { colour: [200, 30, 40] as Rgb, opacity: 1 };
    const look = lookOf({ ...PLAIN, bold: true, plate });
    expect(distance(look?.textColour, WHITE)).toBeLessThan(20);
    expect(distance(look?.plate?.colour, plate.colour)).toBeLessThan(20);
    expect(look?.plate?.opacity).toBe(1);
    expect(look?.bold).toBe(true);
  });

  test("finds the word in another colour", () => {
    const mark = { word: 1, colour: YELLOW, box: false };
    const look = lookOf({ ...PLAIN, bold: true, mark }, { markEach: true });
    expect(distance(look?.textColour, WHITE)).toBeLessThan(20);
    expect(distance(look?.highlight?.colour, YELLOW)).toBeLessThan(40);
    expect(look?.highlight?.box).toBe(false);
  });

  test("finds the word on a coloured box", () => {
    const mark = { word: 1, colour: BLUE, box: true };
    const look = lookOf({ ...PLAIN, bold: true, mark }, { markEach: true });
    expect(distance(look?.textColour, WHITE)).toBeLessThan(20);
    expect(distance(look?.highlight?.colour, BLUE)).toBeLessThan(40);
    expect(look?.highlight?.box).toBe(true);
    expect(look?.plate).toBeNull();
  });

  test("says nothing when there are no letters", () => {
    const scans = SEEDS.map((seed) => {
      const image = createImage(scene(seed));
      const box = { x: 0.3, y: 0.7, width: 0.4, height: 0.07 };
      return scanLine(image, { text: "ghost", confidence: 0.9, ...box }, FREE);
    });
    expect(readLook(scans, ["ghost"])).toBeNull();
  });
});

describe("isUppercase", () => {
  test("needs letters, and nearly all of them in capitals", () => {
    expect(isUppercase(["HOLD THE LINE", "NOW"])).toBe(true);
    expect(isUppercase(["Hold The Line"])).toBe(false);
    expect(isUppercase(["2024"])).toBe(false);
  });
});

describe("showsMark", () => {
  test("tells whether the same words are still there", () => {
    const words = { ...PLAIN, bold: true, text: "BIG NEWS", x: 0.3, y: 0.3 };
    const first = createImage(scene(1));
    const mark = markTitle(first, drawWords(first, words), FREE);
    const later = createImage(scene(2));
    if (!mark) {
      throw new Error("no letters found");
    }
    expect(showsMark(later, mark)).toBe(false);
    drawWords(later, words);
    expect(showsMark(later, mark)).toBe(true);
    const bright = createImage(() => WHITE);
    expect(showsMark(bright, mark)).toBe(false);
  });
});

test("hexDistance reads a colour", () => {
  expect(hexDistance("#ffd600", YELLOW)).toBe(0);
});
