import { describe, expect, test } from "bun:test";
import type { Pixels, Rgb } from "@/studio/references/measure/pixels";
import {
  measureSubject,
  measureThumbnail,
} from "@/studio/references/measure/thumbnail";
import {
  createImage,
  drawWords,
  HEIGHT,
  hexDistance,
  WIDTH,
} from "./synthetic";

const NAVY: Rgb = [20, 30, 90];
const YELLOW: Rgb = [255, 214, 0];
const plain = (): Pixels => createImage(() => NAVY);

const headline = (image: Pixels) => [
  drawWords(image, {
    text: "NEVER DO",
    x: 0.3,
    y: 0.3,
    em: 60,
    colour: YELLOW,
    bold: true,
  }),
  drawWords(image, {
    text: "THIS AGAIN",
    x: 0.32,
    y: 0.55,
    em: 60,
    colour: YELLOW,
    bold: true,
  }),
];

/** A picture where only this part was left after cutting out. */
const cutOutOf = (isFront: (x: number, y: number) => boolean): Pixels => {
  const image = plain();
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      image.data[(y * WIDTH + x) * 4 + 3] = isFront(x, y) ? 255 : 0;
    }
  }
  return image;
};

describe("measureThumbnail", () => {
  test("measures the words of the headline", () => {
    const image = plain();
    const found = measureThumbnail({ image, lines: headline(image) });
    const text = found?.value.text;
    expect(text?.words).toBe(4);
    expect(text?.uppercase).toBe(true);
    expect(text?.x).toBeCloseTo(0.32, 1);
    expect(text?.y).toBeCloseTo(0.42, 1);
    expect(Math.abs((text?.size ?? 0) * HEIGHT - 60)).toBeLessThan(15);
    expect(hexDistance(text?.textColor ?? "#000000", YELLOW)).toBeLessThan(40);
    expect(text?.share).toBeGreaterThan(0.05);
    expect(found?.confidence).toBeGreaterThanOrEqual(0.5);
  });

  test("leaves small print and unsure words out", () => {
    const image = plain();
    const [line] = headline(image);
    const found = measureThumbnail({
      image,
      lines: [
        { ...line, height: 0.02 },
        { ...line, confidence: 0.3 },
      ],
    });
    expect(found?.value.text).toBeNull();
    expect(found?.value.colour.palette).toHaveLength(2);
  });

  test("says nothing about a subject nobody looked for", () => {
    const found = measureThumbnail({ image: plain(), lines: [] });
    expect(found?.value).not.toHaveProperty("subject");
    expect(found?.value.colour.brightness).toBeLessThan(0.2);
  });

  test("gives nothing for an empty picture", () => {
    const image = { data: new Uint8ClampedArray(), width: 0, height: 0 };
    expect(measureThumbnail({ image, lines: [] })).toBeNull();
  });
});

describe("measureSubject", () => {
  test("finds where the subject stands", () => {
    const subject = measureSubject(
      cutOutOf((x, y) => x >= 400 && x < 600 && y >= 60)
    );
    expect(subject?.x).toBeCloseTo(500 / WIDTH, 1);
    expect(subject?.width).toBeCloseTo(200 / WIDTH, 1);
    expect(subject?.height).toBeCloseTo(300 / HEIGHT, 1);
  });

  test("a speck or the whole picture is no subject", () => {
    expect(measureSubject(cutOutOf((x, y) => x < 20 && y < 20))).toBeNull();
    expect(measureSubject(cutOutOf(() => true))).toBeNull();
  });
});
