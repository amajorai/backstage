// What a thumbnail looks like: its light and colours, the words on it (how
// much of the picture they take, where, how big and how they are drawn) and
// where the person or thing in front stands. Words and numbers only: what
// the words say is not kept. Pure.

import { measureColour } from "@/studio/references/measure/colour";
import {
  type LineScan,
  scanLine,
  shareOf,
  tallyOf,
} from "@/studio/references/measure/line-scan";
import { roundTo } from "@/studio/references/measure/numbers";
import {
  colourDistance,
  type Pixels,
  type Rgb,
  toHex,
} from "@/studio/references/measure/pixels";
import { isUppercase, readLook } from "@/studio/references/measure/text-look";
import type { TextBox } from "@/studio/references/text-finder";
import type {
  Measured,
  ThumbnailFinding,
  ThumbnailSubject,
  ThumbnailText,
} from "@/studio/references/types";

const MIN_TEXT_CONFIDENCE = 0.6;
/** Smaller lines are a logo or print on something in the picture. */
const MIN_LINE_HEIGHT = 0.04;
/** Lines at least this tall against the tallest one are the headline. */
const HEADLINE = 0.5;
const SPACE = /\s+/;
const PLACES = 3;

/** How sure one picture is: without words, and with words well read. */
const SURE_WITHOUT_WORDS = 0.85;
const SURE_WITH_LOOK = 0.6;
const SURE_LOOK_ADDS = 0.3;
const SURE_ROUGHLY = 0.5;

const round = (value: number): number => roundTo(value, PLACES);

interface Place {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const placeOf = ([first, ...others]: [TextBox, ...TextBox[]]): Place =>
  others.reduce<Place>(
    (place, line) => ({
      left: Math.min(place.left, line.x),
      top: Math.min(place.top, line.y),
      right: Math.max(place.right, line.x + line.width),
      bottom: Math.max(place.bottom, line.y + line.height),
    }),
    {
      left: first.x,
      top: first.y,
      right: first.x + first.width,
      bottom: first.y + first.height,
    }
  );

const overlaps = (a: TextBox, b: TextBox): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width;

/** Whether no other line is right above or below. */
const freeOf = (
  line: TextBox,
  lines: readonly TextBox[]
): { above: boolean; below: boolean } => {
  const middle = line.y + line.height / 2;
  const near = lines.filter(
    (other) =>
      other !== line &&
      overlaps(line, other) &&
      Math.abs(other.y + other.height / 2 - middle) < line.height * 2
  );
  return {
    above: !near.some((other) => other.y + other.height / 2 < middle),
    below: !near.some((other) => other.y + other.height / 2 >= middle),
  };
};

/** Letters fill about this much of their box; heavy ones more. */
const HEAVY_INK = 0.34;
/** A colour with less of the box is an edge or a detail. */
const LEAST_INK = 0.1;
const WHITE: Rgb = [255, 255, 255];

/**
 * When the lines do not agree on a colour: the one in the box of the largest
 * line that differs most from what is around it.
 */
const roughLook = ({
  pixels,
  box,
}: LineScan): { colour: Rgb; bold: boolean } => {
  const whole = { left: 0, top: 0, right: pixels.width, bottom: pixels.height };
  const around = tallyOf(pixels, whole).top(1).at(0)?.colour ?? WHITE;
  const inside = tallyOf(pixels, box).top(5, LEAST_INK);
  const colour = inside.reduce<Rgb>(
    (best, entry) =>
      colourDistance(entry.colour, around) > colourDistance(best, around)
        ? entry.colour
        : best,
    inside[0]?.colour ?? WHITE
  );
  return { colour, bold: shareOf(pixels, box, colour) >= HEAVY_INK };
};

const wordsIn = (lines: readonly TextBox[]): number =>
  lines.reduce(
    (sum, { text }) => sum + text.trim().split(SPACE).filter(Boolean).length,
    0
  );

const measureText = (
  image: Pixels,
  lines: readonly TextBox[]
): { text: ThumbnailText; sure: number } | null => {
  const clear = lines
    .filter(
      (line) =>
        line.confidence >= MIN_TEXT_CONFIDENCE && line.height >= MIN_LINE_HEIGHT
    )
    .sort((a, b) => b.height - a.height);
  const [largest, ...others] = clear;
  if (!largest) {
    return null;
  }
  const headline: [TextBox, ...TextBox[]] = [
    largest,
    ...others.filter(({ height }) => height >= largest.height * HEADLINE),
  ];
  const place = placeOf(headline);
  const scanned = headline.map((line) =>
    scanLine(image, line, freeOf(line, clear))
  );
  const texts = headline.map(({ text }) => text);
  const look = readLook(scanned, texts);
  const rough = look ? null : roughLook(scanned[0]);
  const short = Math.min(image.width, image.height);
  return {
    text: {
      words: wordsIn(clear),
      share: round(
        Math.min(
          1,
          clear.reduce((sum, { width, height }) => sum + width * height, 0)
        )
      ),
      x: round((place.left + place.right) / 2),
      y: round((place.top + place.bottom) / 2),
      size: round(look?.size ?? (largest.height * image.height) / short),
      textColor: toHex(look?.textColour ?? rough?.colour ?? WHITE),
      strokeColor: look?.stroke ? toHex(look.stroke) : null,
      plateColor: look?.plate ? toHex(look.plate.colour) : null,
      uppercase: isUppercase(texts),
      bold: look?.bold ?? rough?.bold ?? false,
    },
    sure: look
      ? SURE_WITH_LOOK + SURE_LOOK_ADDS * look.confidence
      : SURE_ROUGHLY,
  };
};

const SOLID = 128;
/** Less of the picture is a speck, more is the picture itself. */
const SUBJECT_SHARE = { min: 0.02, max: 0.92 } as const;
/** Loose bits at the outer ends do not count. */
const LOOSE = 0.02;

/** From where to where the middle part of the counts lies, 0 to 1. */
const spanOf = (
  counts: Float64Array,
  total: number
): { from: number; to: number } => {
  const spare = total * LOOSE;
  let from = 0;
  let passed = counts[0];
  while (passed < spare && from < counts.length - 1) {
    from += 1;
    passed += counts[from];
  }
  let to = counts.length - 1;
  passed = counts[to];
  while (passed < spare && to > from) {
    to -= 1;
    passed += counts[to];
  }
  return { from: from / counts.length, to: (to + 1) / counts.length };
};

/**
 * The person or thing in front, from the same picture with its background
 * taken away. Null when nothing, or everything, was left.
 */
export const measureSubject = (cutOut: Pixels): ThumbnailSubject | null => {
  const { data, width, height } = cutOut;
  const columns = new Float64Array(width);
  const rows = new Float64Array(height);
  let total = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] >= SOLID) {
        columns[x] += 1;
        rows[y] += 1;
        total += 1;
      }
    }
  }
  const share = total / Math.max(1, width * height);
  if (share < SUBJECT_SHARE.min || share > SUBJECT_SHARE.max) {
    return null;
  }
  const across = spanOf(columns, total);
  const down = spanOf(rows, total);
  return {
    x: round((across.from + across.to) / 2),
    y: round((down.from + down.to) / 2),
    width: round(across.to - across.from),
    height: round(down.to - down.from),
  };
};

/**
 * `cutOut` is the picture without its background; leave it out when nobody
 * looked for a subject. Null for an empty picture.
 */
export const measureThumbnail = ({
  image,
  lines,
  cutOut,
}: {
  image: Pixels;
  /** The words the text finder saw in it. */
  lines: readonly TextBox[];
  cutOut?: Pixels;
}): Measured<ThumbnailFinding> | null => {
  if (image.width === 0 || image.height === 0) {
    return null;
  }
  const colour = measureColour([image], [], null);
  if (!colour) {
    return null;
  }
  const text = measureText(image, lines);
  return {
    value: {
      colour: colour.value,
      text: text?.text ?? null,
      ...(cutOut ? { subject: measureSubject(cutOut) } : {}),
    },
    confidence: roundTo(text?.sure ?? SURE_WITHOUT_WORDS, 2),
    moments: [],
  };
};
