// A still boiled down to a small grid of colours and a colour count, to tell
// whether two stills show the same picture, a part that changed, or another
// shot. Pure.

import { lumaOf, type Pixels } from "@/studio/references/measure/pixels";

const GRID = 24;
const CELLS = GRID * GRID;
/** Every second pixel both ways is enough for averages. */
const STRIDE = 2;
const BINS = 4;
/** A cell with less variation than this is a plain area. */
const PLAIN = 4;
/** JPEG noise moves the average of a cell by less than this. */
const SAME = 1.6;

export interface FramePrint {
  /** Average red, green, blue of each cell, row by row. */
  colours: Float32Array;
  /** How much the brightness varies inside each cell. */
  texture: Float32Array;
  /** Share of the pixels in each of 4 x 4 x 4 colours. */
  histogram: Float32Array;
}

export interface PrintComparison {
  /**
   * Share of the cells with something in them that did not change at all.
   * Plain areas (borders, black bars) say nothing and are left out; 0 when
   * everything is plain.
   */
  sameShare: number;
  /** Average colour difference of the cells, 0 to 255. */
  difference: number;
  /** 0 for the same colours in the same amounts, 1 for no colour shared. */
  histogram: number;
}

export const printFrame = (image: Pixels): FramePrint => {
  const { data, width, height } = image;
  const colours = new Float32Array(CELLS * 3);
  const squares = new Float64Array(CELLS);
  const sums = new Float64Array(CELLS);
  const counts = new Float32Array(CELLS);
  const histogram = new Float32Array(BINS ** 3);
  let total = 0;
  for (let y = 0; y < height; y += STRIDE) {
    const row = Math.floor((y * GRID) / height) * GRID;
    for (let x = 0; x < width; x += STRIDE) {
      const cell = row + Math.floor((x * GRID) / width);
      const at = (y * width + x) * 4;
      const red = data[at];
      const green = data[at + 1];
      const blue = data[at + 2];
      const luma = lumaOf(red, green, blue);
      colours[cell * 3] += red;
      colours[cell * 3 + 1] += green;
      colours[cell * 3 + 2] += blue;
      sums[cell] += luma;
      squares[cell] += luma * luma;
      counts[cell] += 1;
      histogram[
        Math.floor(red / 64) * BINS * BINS +
          Math.floor(green / 64) * BINS +
          Math.floor(blue / 64)
      ] += 1;
      total += 1;
    }
  }
  const texture = new Float32Array(CELLS);
  for (let cell = 0; cell < CELLS; cell += 1) {
    const count = Math.max(1, counts[cell]);
    colours[cell * 3] /= count;
    colours[cell * 3 + 1] /= count;
    colours[cell * 3 + 2] /= count;
    const middle = sums[cell] / count;
    texture[cell] = Math.sqrt(
      Math.max(0, squares[cell] / count - middle * middle)
    );
  }
  for (let bin = 0; bin < histogram.length; bin += 1) {
    histogram[bin] /= Math.max(1, total);
  }
  return { colours, texture, histogram };
};

export const comparePrints = (
  a: FramePrint,
  b: FramePrint
): PrintComparison => {
  let busy = 0;
  let same = 0;
  let difference = 0;
  for (let cell = 0; cell < CELLS; cell += 1) {
    const red = Math.abs(a.colours[cell * 3] - b.colours[cell * 3]);
    const green = Math.abs(a.colours[cell * 3 + 1] - b.colours[cell * 3 + 1]);
    const blue = Math.abs(a.colours[cell * 3 + 2] - b.colours[cell * 3 + 2]);
    difference += (red + green + blue) / 3;
    if (Math.max(a.texture[cell], b.texture[cell]) < PLAIN) {
      continue;
    }
    busy += 1;
    if (
      Math.max(red, green, blue) < SAME &&
      Math.abs(a.texture[cell] - b.texture[cell]) < SAME
    ) {
      same += 1;
    }
  }
  let histogram = 0;
  for (let bin = 0; bin < a.histogram.length; bin += 1) {
    histogram += Math.abs(a.histogram[bin] - b.histogram[bin]) / 2;
  }
  return {
    // A handful of busy cells is too little to go by.
    sameShare: busy < CELLS * 0.02 ? 0 : same / busy,
    difference: difference / CELLS,
    histogram,
  };
};
