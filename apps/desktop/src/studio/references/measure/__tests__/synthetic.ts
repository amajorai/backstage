// Pictures made in code for the tests of the measuring: soft moving scenes,
// pages of a screen recording, borders, camera pictures and words. The words
// use made-up letters (two stems and a bar) with the heights and thickness
// of a common sans serif, so their true size and look are known.

import type { Pixels, Rgb } from "@/studio/references/measure/pixels";
import type { TextBox } from "@/studio/references/text-finder";

export const WIDTH = 640;
export const HEIGHT = 360;

type Paint = (x: number, y: number) => Rgb;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

export const createImage = (
  paint: Paint,
  width = WIDTH,
  height = HEIGHT
): Pixels => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [red, green, blue] = paint(x, y);
      const at = (y * width + x) * 4;
      data[at] = red;
      data[at + 1] = green;
      data[at + 2] = blue;
      data[at + 3] = 255;
    }
  }
  return { data, width, height };
};

/** The same number between 0 and 1 for the same seed, every time. */
export const noise = (seed: number): number => {
  const value = Math.sin(seed * 12.9898 + 4.1414) * 43_758.5453;
  return value - Math.floor(value);
};

/** A soft picture, another one for each seed; `shift` moves it a little. */
export const scene = (
  seed: number,
  { shift = 0, base = [100, 100, 100] as Rgb } = {}
): Paint => {
  const waves = ([0, 1, 2] as const).map((channel) => {
    const across = noise(seed * 7 + channel) * Math.PI * 2 + shift;
    const down = noise(seed * 7 + channel + 3) * Math.PI * 2 + shift;
    return {
      x: Float32Array.from(
        { length: WIDTH },
        (_, x) => base[channel] + 35 * Math.sin(x * 0.03 + across)
      ),
      y: Float32Array.from(
        { length: HEIGHT },
        (_, y) => 25 * Math.sin(y * 0.015 + down)
      ),
    };
  });
  return (x, y) => [
    waves[0].x[x] + waves[0].y[y],
    waves[1].x[x] + waves[1].y[y],
    waves[2].x[x] + waves[2].y[y],
  ];
};

const MENU_HEIGHT = 32;

/** A page of an app: a menu that is always the same, and rows of dashes. */
export const page =
  (seed: number): Paint =>
  (x, y) => {
    if (y < MENU_HEIGHT) {
      return y > 5 && y < 27 && x % 12 < 6 ? [60, 60, 60] : [225, 225, 225];
    }
    const row = Math.floor(y / 18);
    const dash = Math.floor(x / 9);
    const isInk = y % 18 < 9 && noise(seed * 977 + row * 83 + dash) > 0.5;
    return isInk ? [70, 70, 80] : [250, 250, 250];
  };

export const mix = (a: Pixels, b: Pixels, amount: number): Pixels => ({
  width: a.width,
  height: a.height,
  data: a.data.map((value, at) => value + (b.data[at] - value) * amount),
});

const blend = (
  image: Pixels,
  x: number,
  y: number,
  colour: Rgb,
  amount: number
): void => {
  if (amount <= 0 || x < 0 || y < 0 || x >= image.width || y >= image.height) {
    return;
  }
  const at = (y * image.width + x) * 4;
  for (const channel of [0, 1, 2] as const) {
    const old = image.data[at + channel];
    image.data[at + channel] = old + (colour[channel] - old) * amount;
  }
};

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Pixels half covered by the edge get half of the colour. */
export const fillBox = (
  image: Pixels,
  box: Box,
  colour: Rgb,
  opacity = 1
): void => {
  for (let y = Math.floor(box.top); y < box.bottom; y += 1) {
    const tall = Math.min(y + 1, box.bottom) - Math.max(y, box.top);
    for (let x = Math.floor(box.left); x < box.right; x += 1) {
      const wide = Math.min(x + 1, box.right) - Math.max(x, box.left);
      blend(image, x, y, colour, tall * wide * opacity);
    }
  }
};

/** A picture with round corners; half of the side as `radius` is a circle. */
export const fillRound = (
  image: Pixels,
  box: Box,
  radius: number,
  paint: Paint
): void => {
  const middleX = (box.left + box.right) / 2;
  const middleY = (box.top + box.bottom) / 2;
  for (let y = Math.floor(box.top); y < box.bottom; y += 1) {
    for (let x = Math.floor(box.left); x < box.right; x += 1) {
      const outX =
        Math.abs(x + 0.5 - middleX) - (box.right - box.left) / 2 + radius;
      const outY =
        Math.abs(y + 0.5 - middleY) - (box.bottom - box.top) / 2 + radius;
      const away =
        Math.hypot(Math.max(0, outX), Math.max(0, outY)) +
        Math.min(0, Math.max(outX, outY)) -
        radius;
      blend(image, x, y, paint(x, y), clamp01(0.5 - away));
    }
  }
};

export interface Words {
  text: string;
  /** Middle of the line, fractions of the picture. */
  x: number;
  y: number;
  /** Font size in pixels. */
  em: number;
  colour: Rgb;
  bold?: boolean;
  outline?: Rgb;
  plate?: { colour: Rgb; opacity: number };
  /** One word in another colour, or on a box of that colour. */
  mark?: { word: number; colour: Rgb; box: boolean };
}

const ADVANCE = 0.6;
const CAPITAL = 0.72;
const SMALL = 0.53;
const TAIL = 0.2;
const SIDE = 0.08;
const TALL = /[A-Z0-9bdfhklij]/;
const TAILED = /[gjpqy]/;
const OUTLINE = 0.1;

/** The parts of one letter, for its left edge and its baseline. */
const letterParts = (
  letter: string,
  left: number,
  baseline: number,
  em: number,
  stem: number
): Box[] => {
  const isCapital = letter === letter.toUpperCase();
  const first = TALL.test(letter) ? CAPITAL : SMALL;
  const second = isCapital ? CAPITAL : SMALL;
  const inner = left + em * SIDE;
  const outer = left + em * (ADVANCE - SIDE);
  const middle = baseline - em * second * 0.5;
  return [
    {
      left: inner,
      right: inner + stem,
      top: baseline - em * first,
      bottom: baseline,
    },
    {
      left: outer - stem,
      right: outer,
      top: baseline - em * second,
      bottom: baseline + (TAILED.test(letter) ? em * TAIL : 0),
    },
    {
      left: inner,
      right: outer,
      top: middle - stem * 0.4,
      bottom: middle + stem * 0.4,
    },
  ];
};

const grow = (box: Box, by: number): Box => ({
  left: box.left - by,
  top: box.top - by,
  right: box.right + by,
  bottom: box.bottom + by,
});

/** Draws one line, and gives the box a text finder would. */
export const drawWords = (image: Pixels, words: Words): TextBox => {
  const { text, em, colour, mark } = words;
  const width = text.length * ADVANCE * em;
  const left = words.x * image.width - width / 2;
  const middle = words.y * image.height;
  const baseline = middle + (em * CAPITAL) / 2;
  const stem = em * (words.bold ? 0.16 : 0.085);
  if (words.plate) {
    fillBox(
      image,
      {
        left: left - em * 0.55,
        right: left + width + em * 0.55,
        top: middle - em * 0.925,
        bottom: middle + em * 0.925,
      },
      words.plate.colour,
      words.plate.opacity
    );
  }
  const parts: { box: Box; colour: Rgb }[] = [];
  let at = left;
  for (const [index, word] of text.split(" ").entries()) {
    const marked = mark?.word === index ? mark : null;
    if (marked?.box) {
      fillBox(
        image,
        {
          left: at - em * 0.2,
          right: at + word.length * ADVANCE * em + em * 0.2,
          top: middle - em * 0.6,
          bottom: middle + em * 0.6,
        },
        marked.colour
      );
    }
    for (const letter of word) {
      for (const box of letterParts(letter, at, baseline, em, stem)) {
        parts.push({
          box,
          colour: marked && !marked.box ? marked.colour : colour,
        });
      }
      at += ADVANCE * em;
    }
    at += ADVANCE * em;
  }
  if (words.outline) {
    for (const { box } of parts) {
      fillBox(image, grow(box, em * OUTLINE), words.outline);
    }
  }
  for (const part of parts) {
    fillBox(image, part.box, part.colour);
  }
  const top = baseline - em * (CAPITAL + SIDE);
  const bottom = baseline + em * ((TAILED.test(text) ? TAIL : 0) + SIDE);
  return {
    text,
    confidence: 0.95,
    x: left / image.width,
    y: top / image.height,
    width: width / image.width,
    height: (bottom - top) / image.height,
  };
};

/** A line as the text finder gives it, without a picture. */
export const lineAt = (
  text: string,
  x: number,
  y: number,
  height = 0.06
): TextBox => {
  const width = Math.min(0.96, text.length * height * 0.38);
  return {
    text,
    confidence: 0.95,
    x: x - width / 2,
    y: y - height / 2,
    width,
    height,
  };
};

/** Distance between a `#rrggbb` and a colour, 0 to 441. */
export const hexDistance = (hex: string | null, colour: Rgb): number => {
  if (!hex) {
    return Number.POSITIVE_INFINITY;
  }
  const part = (from: number) => Number.parseInt(hex.slice(from, from + 2), 16);
  return Math.hypot(
    part(1) - colour[0],
    part(3) - colour[1],
    part(5) - colour[2]
  );
};
