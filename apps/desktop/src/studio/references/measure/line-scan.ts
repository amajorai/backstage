// One line of words in a still, cut out with what is around it, and a first
// guess at the colour of its letters. Letters are thin, run along the whole
// line and are not found above or below it. An outline looks the same, but
// it is outside the letters on every row. Pure.

import { quantile } from "@/studio/references/measure/numbers";
import {
  type ColourShare,
  ColourTally,
  clipRect,
  colourDistance,
  cutOut,
  type PixelRect,
  type Pixels,
  pixelAt,
  type Rgb,
} from "@/studio/references/measure/pixels";
import type { TextBox } from "@/studio/references/text-finder";

export interface LineScan {
  /** The line with room around it. */
  pixels: Pixels;
  /** The finder's box inside `pixels`. */
  box: PixelRect;
  text: string;
  /** Shorter side of the whole still, in pixels. */
  short: number;
  /** No other line of the same block right above or below. */
  freeAbove: boolean;
  freeBelow: boolean;
}

/** Colours this close are the same paint. */
export const SAME_PAINT = 60;
const ROOM_Y = 1.8;
const ROOM_X = 0.4;

export const scanLine = (
  image: Pixels,
  line: TextBox,
  free: { above: boolean; below: boolean }
): LineScan => {
  const left = line.x * image.width;
  const top = line.y * image.height;
  const right = left + line.width * image.width;
  const bottom = top + line.height * image.height;
  const height = bottom - top;
  const room = clipRect(
    {
      left: left - height * ROOM_X,
      top: top - height * ROOM_Y,
      right: right + height * ROOM_X,
      bottom: bottom + height * ROOM_Y,
    },
    image.width,
    image.height
  );
  const pixels = cutOut(image, room);
  return {
    pixels,
    box: clipRect(
      {
        left: left - room.left,
        top: top - room.top,
        right: right - room.left,
        bottom: bottom - room.top,
      },
      pixels.width,
      pixels.height
    ),
    text: line.text,
    short: Math.min(image.width, image.height),
    freeAbove: free.above,
    freeBelow: free.below,
  };
};

/** Share of a part of the picture that has a colour; 0 for an empty part. */
export const shareOf = (
  pixels: Pixels,
  rect: PixelRect,
  colour: Rgb,
  within = SAME_PAINT
): number => {
  const area = clipRect(rect, pixels.width, pixels.height);
  let count = 0;
  let total = 0;
  for (let y = area.top; y < area.bottom; y += 1) {
    for (let x = area.left; x < area.right; x += 1) {
      total += 1;
      count += colourDistance(pixelAt(pixels, x, y), colour) < within ? 1 : 0;
    }
  }
  return total === 0 ? 0 : count / total;
};

export const tallyOf = (pixels: Pixels, rect: PixelRect): ColourTally => {
  const area = clipRect(rect, pixels.width, pixels.height);
  const tally = new ColourTally();
  for (let y = area.top; y < area.bottom; y += 1) {
    for (let x = area.left; x < area.right; x += 1) {
      tally.addColour(pixelAt(pixels, x, y));
    }
  }
  return tally;
};

/**
 * Share of a colour above and below the line, where there are no letters of
 * its own. The next line of the same block has some, so that side is left
 * out; a line between two others takes the side with the fewest.
 */
export const shareOutside = (
  { pixels, box, freeAbove, freeBelow }: LineScan,
  colour: Rgb
): number => {
  const height = box.bottom - box.top;
  const above = {
    ...box,
    top: box.top - height * 0.8,
    bottom: box.top - height * 0.3,
  };
  const below = {
    ...box,
    top: box.bottom + height * 0.3,
    bottom: box.bottom + height * 0.8,
  };
  const over = shareOf(pixels, above, colour);
  const under = shareOf(pixels, below, colour);
  if (freeAbove && freeBelow) {
    return Math.max(over, under);
  }
  if (freeAbove) {
    return over;
  }
  return freeBelow ? under : Math.min(over, under);
};

/** A plate goes on past the letters; the finder's box may end with them. */
const PAST_LETTERS = 0.15;

/** Wide unbroken stretches: a box or a plate, not letters. */
const isSolid = ({ pixels, box }: LineScan, colour: Rgb): boolean => {
  const longest: number[] = [];
  const past = Math.ceil((box.bottom - box.top) * PAST_LETTERS);
  const first = Math.max(0, box.top - past);
  const end = Math.min(pixels.height, box.bottom + past);
  for (let y = first; y < end; y += 1) {
    let run = 0;
    let most = 0;
    for (let x = box.left; x < box.right; x += 1) {
      const isColour =
        colourDistance(pixelAt(pixels, x, y), colour) < SAME_PAINT;
      run = isColour ? run + 1 : 0;
      most = Math.max(most, run);
    }
    longest.push(most);
  }
  return quantile(longest, 0.9) > (box.bottom - box.top) * 1.2;
};

interface Extent {
  first: number;
  last: number;
}

const rowExtent = (
  pixels: Pixels,
  box: PixelRect,
  y: number,
  colour: Rgb
): Extent | null => {
  let first = -1;
  let last = -1;
  for (let x = box.left; x < box.right; x += 1) {
    if (colourDistance(pixelAt(pixels, x, y), colour) < SAME_PAINT) {
      first = first < 0 ? x : first;
      last = x;
    }
  }
  return first < 0 ? null : { first, last };
};

const SLICES = 8;

/** In how many of eight slices of the line a colour shows. */
const slicesWith = ({ pixels, box }: LineScan, colour: Rgb): number => {
  const width = (box.right - box.left) / SLICES;
  return Array.from({ length: SLICES }, (_, index) =>
    shareOf(
      pixels,
      {
        ...box,
        left: box.left + index * width,
        right: box.left + (index + 1) * width,
      },
      colour
    )
  ).filter((share) => share > 0.03).length;
};

/** Whether `inner` lies inside `outer` on most rows, all along the line. */
const isInside = (scan: LineScan, inner: Rgb, outer: Rgb): boolean => {
  const { pixels, box } = scan;
  let rows = 0;
  let inside = 0;
  for (let y = box.top; y < box.bottom; y += 1) {
    const a = rowExtent(pixels, box, y, inner);
    const b = rowExtent(pixels, box, y, outer);
    if (a && b) {
      rows += 1;
      inside += b.first < a.first && b.last > a.last ? 1 : 0;
    }
  }
  return (
    rows > 0 &&
    inside / rows >= 0.6 &&
    slicesWith(scan, inner) >= slicesWith(scan, outer) * 0.7
  );
};

/** How far off the straight line between two colours a mix of them can be. */
const MIX_TOLERANCE = 30;

/** The soft edge of letters on a plate: part letter, part plate. */
const isMix = (colour: Rgb, letters: Rgb, plate: Rgb): boolean => {
  const span = colourDistance(letters, plate);
  const fromLetters = colourDistance(colour, letters);
  const fromPlate = colourDistance(colour, plate);
  return (
    fromLetters < span &&
    fromPlate < span &&
    fromLetters + fromPlate - span < MIX_TOLERANCE
  );
};

/** The likely colour of the letters; null when nothing looks like letters. */
export const guessLetterColour = (scan: LineScan): ColourShare | null => {
  const colours = tallyOf(scan.pixels, scan.box).top(6, 0.04);
  const plates = colours.filter(({ colour }) => isSolid(scan, colour));
  const others = colours.filter((entry) => !plates.includes(entry));
  // `shareOf` counts the letters near a soft edge with it, so the edge can
  // look more common than they are. Grey words with one in white are no edge:
  // there is more of the grey.
  const isSoftEdge = ({ colour, share }: ColourShare): boolean =>
    plates.some((plate) =>
      others.some(
        (letters) =>
          letters.share >= share && isMix(colour, letters.colour, plate.colour)
      )
    );
  const found = others
    .filter((entry) => !isSoftEdge(entry))
    .map(({ colour }) => {
      const share = shareOf(scan.pixels, scan.box, colour);
      return { colour, share: share - 1.5 * shareOutside(scan, colour) };
    })
    .filter((entry) => entry.share >= 0.04)
    .sort((a, b) => b.share - a.share);
  let best: ColourShare | null = null;
  for (const entry of found) {
    const outer = best?.colour;
    const isBetter =
      !(best && outer) ||
      (entry.share >= best.share * 0.25 && isInside(scan, entry.colour, outer));
    if (isBetter) {
      best = entry;
    }
  }
  return best;
};
