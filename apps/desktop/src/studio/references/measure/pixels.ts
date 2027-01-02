// RGBA pixels and colours, without a canvas, so everything measured on a
// still can be tested on pictures made in code. Pure.

/** The part of `ImageData` the measuring reads. */
export type Pixels = Pick<ImageData, "data" | "width" | "height">;

export type Rgb = readonly [red: number, green: number, blue: number];

/** A rectangle in whole pixels; `right` and `bottom` are just outside it. */
export interface PixelRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const pixelAt = (image: Pixels, x: number, y: number): Rgb => {
  const at = (y * image.width + x) * 4;
  return [image.data[at], image.data[at + 1], image.data[at + 2]];
};

/** Brightness of a colour, 0 to 255. */
export const lumaOf = (red: number, green: number, blue: number): number =>
  red * 0.299 + green * 0.587 + blue * 0.114;

/** Straight distance between two colours, 0 to 441. */
export const colourDistance = (a: Rgb, b: Rgb): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The largest difference in one of red, green and blue. */
export const channelDistance = (a: Rgb, b: Rgb): number =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

const hexPair = (value: number): string =>
  Math.min(255, Math.max(0, Math.round(value)))
    .toString(16)
    .padStart(2, "0");

/** `#rrggbb`. */
export const toHex = (colour: Rgb): string =>
  `#${hexPair(colour[0])}${hexPair(colour[1])}${hexPair(colour[2])}`;

/** The rectangle cut to the picture. */
export const clipRect = (
  rect: PixelRect,
  width: number,
  height: number
): PixelRect => ({
  left: Math.min(width, Math.max(0, Math.round(rect.left))),
  top: Math.min(height, Math.max(0, Math.round(rect.top))),
  right: Math.min(width, Math.max(0, Math.round(rect.right))),
  bottom: Math.min(height, Math.max(0, Math.round(rect.bottom))),
});

/** A copy of one part of a picture. */
export const cutOut = (image: Pixels, rect: PixelRect): Pixels => {
  const width = Math.max(0, rect.right - rect.left);
  const height = Math.max(0, rect.bottom - rect.top);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row += 1) {
    const from = ((rect.top + row) * image.width + rect.left) * 4;
    data.set(image.data.subarray(from, from + width * 4), row * width * 4);
  }
  return { data, width, height };
};

export interface ColourShare {
  colour: Rgb;
  /** Share of the counted pixels, 0 to 1. */
  share: number;
}

/** Steps per channel, and how many shades one step holds. */
const LEVELS = 16;
const SHADES = 256 / LEVELS;
const MOST_GROUPS = 64;
/** Colours closer than this count as one. */
const SAME_COLOUR = 48;

/** Counts colours and gives the most used ones, near shades taken together. */
export class ColourTally {
  private readonly counts = new Uint32Array(LEVELS ** 3);
  private readonly sums = new Float64Array(LEVELS ** 3 * 3);
  private total = 0;

  add(red: number, green: number, blue: number): void {
    const bin =
      Math.floor(red / SHADES) * LEVELS * LEVELS +
      Math.floor(green / SHADES) * LEVELS +
      Math.floor(blue / SHADES);
    this.counts[bin] += 1;
    this.sums[bin * 3] += red;
    this.sums[bin * 3 + 1] += green;
    this.sums[bin * 3 + 2] += blue;
    this.total += 1;
  }

  addColour(colour: Rgb): void {
    this.add(colour[0], colour[1], colour[2]);
  }

  /** The most used colours first. Empty when nothing was counted. */
  top(limit: number, leastShare = 0, apart = SAME_COLOUR): ColourShare[] {
    const bins: number[] = [];
    for (const [bin, count] of this.counts.entries()) {
      if (count > 0) {
        bins.push(bin);
      }
    }
    bins.sort((a, b) => this.counts[b] - this.counts[a]);

    // A group keeps the colour of its most used shade: the average would mix
    // in the soft edges of letters.
    const groups: { colour: Rgb; count: number }[] = [];
    for (const bin of bins) {
      const count = this.counts[bin];
      const colour: Rgb = [
        this.sums[bin * 3] / count,
        this.sums[bin * 3 + 1] / count,
        this.sums[bin * 3 + 2] / count,
      ];
      const near = groups.find(
        (group) => colourDistance(group.colour, colour) < apart
      );
      if (near) {
        near.count += count;
      } else if (groups.length < MOST_GROUPS) {
        groups.push({ colour, count });
      }
    }
    return groups
      .sort((a, b) => b.count - a.count)
      .map(({ colour, count }) => ({ colour, share: count / this.total }))
      .filter((entry) => entry.share >= leastShare)
      .slice(0, limit);
  }
}

/** The colour most of the weight agrees on, and its share of the weight. */
export const agreedColour = (
  votes: readonly { colour: Rgb; weight: number }[],
  apart = 70
): ColourShare | null => {
  const total = votes.reduce((sum, vote) => sum + vote.weight, 0);
  if (total <= 0) {
    return null;
  }
  let best: ColourShare | null = null;
  for (const seed of votes) {
    const near = votes.filter(
      (vote) => colourDistance(vote.colour, seed.colour) < apart
    );
    const weight = near.reduce((sum, vote) => sum + vote.weight, 0);
    if (weight / total <= (best?.share ?? 0)) {
      continue;
    }
    const part = (channel: 0 | 1 | 2) =>
      near.reduce((sum, vote) => sum + vote.colour[channel] * vote.weight, 0) /
      weight;
    best = { colour: [part(0), part(1), part(2)], share: weight / total };
  }
  return best;
};
