// How the letters of one line are drawn, once their colour is known: how
// big, how heavy, what is right around them (an outline), what is behind
// them (a plate) and whether one word looks different. Pure.

import {
  type LineScan,
  SAME_PAINT,
  shareOf,
  shareOutside,
  tallyOf,
} from "@/studio/references/measure/line-scan";
import { deviation, median } from "@/studio/references/measure/numbers";
import {
  type ColourShare,
  ColourTally,
  clipRect,
  colourDistance,
  lumaOf,
  type PixelRect,
  pixelAt,
  type Rgb,
} from "@/studio/references/measure/pixels";

/** The picture close to the letters and farther away, for a plate. */
export interface PlateSample {
  near: Rgb;
  far: Rgb;
  /** How much the brightness varies along each. */
  nearVaries: number;
  farVaries: number;
}

/** A word that looks different from the others of its line. */
export interface WordMark {
  word: number;
  colour: Rgb;
  /** On a coloured box, rather than in other letters. */
  box: boolean;
}

export interface LineLook {
  /** Font size in pixels of the still. */
  em: number;
  /** Thickness of the letters over the font size. */
  stem: number;
  /** Most common colour right outside the letters. */
  edge: ColourShare | null;
  /** How much of that colour there also is a little farther away. */
  edgeFar: number | null;
  plates: PlateSample[];
  mark: WordMark | null;
  /** Words in the line, for marks. */
  words: number;
}

/** How close to the letter colour a pixel counts as letter. */
const LETTER = 90;
/** Parts of the font size: capitals, small letters, tails. */
const CAPITAL = 0.72;
const SMALL = 0.53;
const TAIL = 0.2;
const HAS_TALL = /[\p{Lu}\p{N}bdfhklßij]/u;
const HAS_MIDDLE = /t/;
const HAS_TAIL = /[gjpqyç]/;
const SPACE = /\s+/;

interface Ink {
  top: number;
  /** Just below the last row with letters. */
  bottom: number;
  /** Just below the letters without tails. */
  baseline: number;
  em: number;
}

const isLetter = (scan: LineScan, colour: Rgb, x: number, y: number): boolean =>
  x >= 0 &&
  x < scan.pixels.width &&
  colourDistance(pixelAt(scan.pixels, x, y), colour) < LETTER;

/** Height of the letters as drawn for a font size of 1. */
const inkShape = (text: string): { up: number; down: number } => {
  let up = SMALL;
  if (HAS_TALL.test(text)) {
    up = CAPITAL;
  } else if (HAS_MIDDLE.test(text)) {
    up = 0.65;
  }
  return { up, down: HAS_TAIL.test(text) ? TAIL : 0 };
};

/** Walks from the middle of the line until the letters end. */
const inkEnd = (
  counts: readonly number[],
  from: number,
  step: 1 | -1
): number => {
  let end = from;
  let misses = 0;
  for (let at = from; at >= 0 && at < counts.length; at += step) {
    if (counts[at] >= 2) {
      end = at;
      misses = 0;
    } else {
      misses += 1;
      // The dot of an i is a gap too.
      if (misses > 2) {
        break;
      }
    }
  }
  return end;
};

const findInk = (scan: LineScan, colour: Rgb): Ink | null => {
  const { box, pixels } = scan;
  const height = box.bottom - box.top;
  const start = Math.max(0, Math.round(box.top - height * 0.25));
  const stop = Math.min(pixels.height, Math.round(box.bottom + height * 0.25));
  const counts: number[] = [];
  for (let y = start; y < stop; y += 1) {
    let count = 0;
    for (let x = box.left; x < box.right; x += 1) {
      count += isLetter(scan, colour, x, y) ? 1 : 0;
    }
    counts.push(count);
  }
  const middle = counts.slice(
    Math.round(counts.length * 0.3),
    Math.round(counts.length * 0.7)
  );
  const most = Math.max(0, ...middle);
  if (most < 2) {
    return null;
  }
  const from = Math.round(counts.length * 0.3) + middle.indexOf(most);
  const top = start + inkEnd(counts, from, -1);
  const bottom = start + inkEnd(counts, from, 1) + 1;
  const ink = bottom - top;
  if (ink < height * 0.3 || ink > height * 1.3 || ink < 4) {
    return null;
  }
  const { up, down } = inkShape(scan.text);
  const em = ink / (up + down);
  return { top, bottom, baseline: Math.round(bottom - down * em), em };
};

/** Start and end (just after) of each stretch of letter on a row. */
const runsOn = (scan: LineScan, colour: Rgb, y: number): [number, number][] => {
  const runs: [number, number][] = [];
  let start = -1;
  for (let x = scan.box.left; x <= scan.box.right; x += 1) {
    const isInk = x < scan.box.right && isLetter(scan, colour, x, y);
    if (isInk && start < 0) {
      start = x;
    } else if (!isInk && start >= 0) {
      runs.push([start, x]);
      start = -1;
    }
  }
  return runs;
};

/** The colour right outside the letters, past the soft edge. */
const findEdge = (
  scan: LineScan,
  colour: Rgb,
  ink: Ink
): ColourShare | null => {
  const tally = new ColourTally();
  const { pixels } = scan;
  const addFarthest = (near: number, next: number, y: number) => {
    if (Math.min(near, next) < 0 || Math.max(near, next) >= pixels.width) {
      return;
    }
    const a = pixelAt(pixels, near, y);
    const b = pixelAt(pixels, next, y);
    tally.addColour(
      colourDistance(a, colour) > colourDistance(b, colour) ? a : b
    );
  };
  for (let y = ink.top; y < ink.bottom; y += 1) {
    for (const [start, end] of runsOn(scan, colour, y)) {
      addFarthest(start - 1, start - 2, y);
      addFarthest(end, end + 1, y);
    }
  }
  return tally.top(1)[0] ?? null;
};

/** How much of a pixel a letter covers, from its colour. */
const coverage = (
  scan: LineScan,
  colour: Rgb,
  edge: Rgb,
  x: number,
  y: number
): number => {
  if (x < 0 || x >= scan.pixels.width) {
    return 0;
  }
  const away = colourDistance(pixelAt(scan.pixels, x, y), colour);
  const whole = Math.max(1, colourDistance(edge, colour));
  return Math.max(0, 1 - away / whole);
};

/** Usual thickness of upright strokes, in pixels. */
const findStem = (scan: LineScan, colour: Rgb, edge: Rgb, ink: Ink): number => {
  const widths: number[] = [];
  const body = ink.baseline - ink.top;
  const from = Math.round(ink.top + body * 0.3);
  const to = Math.round(ink.top + body * 0.8);
  for (let y = from; y < to; y += 1) {
    for (const [start, end] of runsOn(scan, colour, y)) {
      // Longer stretches are the bars of letters, not their stems.
      if (end - start <= Math.max(2, ink.em * 0.35)) {
        widths.push(
          end -
            start +
            coverage(scan, colour, edge, start - 1, y) +
            coverage(scan, colour, edge, end, y)
        );
      }
    }
  }
  return median(widths);
};

/** Rows from `from` to `to`, at least one, over the width of the line. */
const strip = (scan: LineScan, from: number, to: number): PixelRect | null => {
  const top = Math.round(from);
  const bottom = Math.max(top + 1, Math.round(to));
  return top < 0 || bottom > scan.pixels.height
    ? null
    : { ...scan.box, top, bottom };
};

const readStrip = (
  scan: LineScan,
  rect: PixelRect
): { colour: Rgb; varies: number } => {
  const { pixels } = scan;
  const channels: [number[], number[], number[]] = [[], [], []];
  const lumas: number[] = [];
  for (let y = rect.top; y < rect.bottom; y += 1) {
    for (let x = rect.left; x < rect.right; x += 1) {
      const [red, green, blue] = pixelAt(pixels, x, y);
      channels[0].push(red);
      channels[1].push(green);
      channels[2].push(blue);
      lumas.push(lumaOf(red, green, blue));
    }
  }
  return {
    colour: [median(channels[0]), median(channels[1]), median(channels[2])],
    varies: deviation(lumas),
  };
};

const findPlates = (scan: LineScan, ink: Ink): PlateSample[] => {
  const { em } = ink;
  const pairs: (readonly [PixelRect | null, PixelRect | null])[] = [];
  if (scan.freeAbove) {
    pairs.push([
      strip(scan, ink.top - em * 0.3, ink.top - em * 0.2),
      strip(scan, ink.top - em * 1.3, ink.top - em * 1.2),
    ]);
  }
  if (scan.freeBelow) {
    pairs.push([
      strip(scan, ink.baseline + em * 0.28, ink.baseline + em * 0.38),
      strip(scan, ink.baseline + em * 1.2, ink.baseline + em * 1.3),
    ]);
  }
  return pairs.flatMap(([near, far]) => {
    if (!(near && far)) {
      return [];
    }
    const close = readStrip(scan, near);
    const away = readStrip(scan, far);
    return [
      {
        near: close.colour,
        far: away.colour,
        nearVaries: close.varies,
        farVaries: away.varies,
      },
    ];
  });
};

/** Share of the edge colour where only the background can be. */
const edgeFarther = (scan: LineScan, ink: Ink, edge: Rgb): number | null => {
  let rect: PixelRect | null = null;
  if (scan.freeAbove) {
    rect = strip(scan, ink.top - ink.em * 0.5, ink.top - ink.em * 0.3);
  } else if (scan.freeBelow) {
    rect = strip(
      scan,
      ink.baseline + ink.em * 0.35,
      ink.baseline + ink.em * 0.55
    );
  }
  return rect ? shareOf(scan.pixels, rect, edge) : null;
};

/** Where each word is, from its letters: close enough for its middle. */
const wordRects = (scan: LineScan, ink: Ink): PixelRect[] => {
  const words = scan.text.trim().split(SPACE);
  const letters = words.join(" ").length;
  const one = (scan.box.right - scan.box.left) / Math.max(1, letters);
  let at = scan.box.left;
  return words.map((word) => {
    const left = at;
    at += (word.length + 1) * one;
    const inset = word.length > 2 ? one * 0.5 : one * 0.15;
    return clipRect(
      {
        left: left + inset,
        right: left + word.length * one - inset,
        top: ink.top,
        bottom: ink.baseline,
      },
      scan.pixels.width,
      scan.pixels.height
    );
  });
};

/** Whether a colour behind a word goes on well above or below the line. */
const goesOn = (
  scan: LineScan,
  ink: Ink,
  rect: PixelRect,
  colour: Rgb
): boolean => {
  const { em, top, baseline } = ink;
  const beyond: PixelRect[] = [];
  if (scan.freeAbove) {
    beyond.push({ ...rect, top: top - em * 0.65, bottom: top - em * 0.5 });
  }
  if (scan.freeBelow) {
    beyond.push({
      ...rect,
      top: baseline + em * 0.5,
      bottom: baseline + em * 0.65,
    });
  }
  return beyond.some((area) => shareOf(scan.pixels, area, colour) > 0.35);
};

/** The word whose letters or background no other word of the line has. */
const findMark = (scan: LineScan, colour: Rgb, ink: Ink): WordMark | null => {
  const rects = wordRects(scan, ink);
  if (rects.length < 2) {
    return null;
  }
  const { pixels } = scan;
  const fills = rects.map((rect) => shareOf(pixels, rect, colour, LETTER));
  const usual = median(fills);
  // Just above the capitals: a box reaches here, letters do not.
  const roof = (rect: PixelRect): PixelRect => ({
    ...rect,
    top: ink.top - Math.max(2, ink.em * 0.14),
    bottom: ink.top - 1,
  });
  let best: (WordMark & { strength: number }) | null = null;
  for (const [word, rect] of rects.entries()) {
    for (const { colour: paint } of tallyOf(pixels, rect).top(5, 0.1)) {
      if (colourDistance(paint, colour) < SAME_PAINT) {
        continue;
      }
      const others = rects.filter((_, index) => index !== word);
      const here = shareOf(pixels, rect, paint);
      const strength =
        here - median(others.map((other) => shareOf(pixels, other, paint)));
      const above = shareOf(pixels, roof(rect), paint);
      const aboveOthers = median(
        others.map((other) => shareOf(pixels, roof(other), paint))
      );
      const isBox =
        here >= 0.2 &&
        above >= 0.6 &&
        aboveOthers < 0.2 &&
        // The picture behind the words has no end there, a box has.
        !goesOn(scan, ink, rect, paint);
      const isLetters = fills[word] < usual * 0.35 && above < 0.4;
      if (
        strength >= 0.1 &&
        (isBox || isLetters) &&
        strength > (best?.strength ?? 0)
      ) {
        best = { word, colour: paint, box: isBox, strength };
      }
    }
  }
  return best ? { word: best.word, colour: best.colour, box: best.box } : null;
};

/** Null when letters of this colour don't stand clear of the picture. */
export const readLine = (scan: LineScan, colour: Rgb): LineLook | null => {
  if (shareOutside(scan, colour) > 0.25) {
    return null;
  }
  const found = findInk(scan, colour);
  if (!found) {
    return null;
  }
  const edge = findEdge(scan, colour, found);
  const contrast = edge ? colourDistance(edge.colour, colour) : LETTER * 2;
  // Half covered rows at the top and bottom fall outside `LETTER`.
  const lost = Math.max(0, 0.5 - LETTER / Math.max(1, contrast)) * 2;
  const { up, down } = inkShape(scan.text);
  const ink = { ...found, em: found.em + lost / (up + down) };
  return {
    em: ink.em,
    stem: edge ? findStem(scan, colour, edge.colour, ink) / ink.em : 0,
    edge,
    edgeFar: edge ? edgeFarther(scan, ink, edge.colour) : null,
    plates: findPlates(scan, ink),
    mark: findMark(scan, colour, ink),
    words: scan.text.trim().split(SPACE).length,
  };
};
