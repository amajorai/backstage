// Turns a picture, or one part of it, into the numbers the models take:
// resized, as three planes, with the usual brightness taken out. Pure.

/** The part of `ImageData` the text finder reads (RGBA). */
export type Picture = Pick<ImageData, "data" | "width" | "height">;

/** A rectangle in pixels, also between them; `right` is just outside it. */
export interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Three planes of `width` x `height` numbers, one after the other. */
export interface Planes extends Size {
  data: Float32Array;
}

/** What is taken from a colour of 0 to 1, and what it is then divided by. */
export interface Scaling {
  mean: readonly [number, number, number];
  spread: readonly [number, number, number];
}

/** The models learned from pictures in the order blue, green, red. */
const BLUE_GREEN_RED = [2, 1, 0] as const;
const CHANNELS = 4;

/** For every new pixel in a row: which old ones it is mixed from. */
export interface Mix {
  size: number;
  /** Room for weights per new pixel. */
  most: number;
  first: Int32Array;
  count: Int32Array;
  weights: Float32Array;
}

/**
 * Mixes the pixels `from` to `to` of a row of `length` into `size` new ones:
 * straight lines between neighbours when it grows, an average of everything
 * under the new pixel when it shrinks.
 */
export const mixFor = (
  from: number,
  to: number,
  length: number,
  size: number
): Mix => {
  const step = (to - from) / size;
  const reach = Math.max(1, step);
  const most = Math.ceil(reach) * 2 + 1;
  const first = new Int32Array(size);
  const count = new Int32Array(size);
  const weights = new Float32Array(size * most);
  for (let index = 0; index < size; index += 1) {
    const inside = from + (index + 0.5) * step - 0.5;
    const centre = Math.min(length - 1, Math.max(0, inside));
    const start = Math.max(0, Math.ceil(centre - reach));
    const end = Math.min(length - 1, Math.floor(centre + reach));
    let sum = 0;
    for (let at = start; at <= end; at += 1) {
      const weight = 1 - Math.abs(at - centre) / reach;
      weights[index * most + at - start] = weight;
      sum += weight;
    }
    for (let at = 0; at <= end - start; at += 1) {
      weights[index * most + at] /= sum;
    }
    first[index] = start;
    count[index] = end - start + 1;
  }
  return { size, most, first, count, weights };
};

/** A row or column of numbers inside a longer list. */
interface Line<T> {
  values: T;
  offset: number;
  stride: number;
}

const mixLine = (
  source: Line<ArrayLike<number>>,
  mix: Mix,
  target: Line<Float32Array>
): void => {
  for (let index = 0; index < mix.size; index += 1) {
    const start = source.offset + mix.first[index] * source.stride;
    const weightsFrom = index * mix.most;
    let sum = 0;
    for (let at = 0; at < mix.count[index]; at += 1) {
      sum +=
        source.values[start + at * source.stride] *
        mix.weights[weightsFrom + at];
    }
    target.values[target.offset + index * target.stride] = sum;
  }
};

/** One part of a picture at a new size, ready for a model. */
export const toPlanes = (
  picture: Picture,
  area: Area,
  size: Size,
  scaling: Scaling
): Planes => {
  const { width, height } = size;
  const columns = mixFor(area.left, area.right, picture.width, width);
  const rows = mixFor(area.top, area.bottom, picture.height, height);
  const firstRow = rows.first[0];
  const lastRow = rows.first[height - 1] + rows.count[height - 1] - 1;
  const narrowed = new Float32Array(width * (lastRow - firstRow + 1));
  const planeSize = width * height;
  const data = new Float32Array(planeSize * BLUE_GREEN_RED.length);
  for (const [plane, channel] of BLUE_GREEN_RED.entries()) {
    for (let row = firstRow; row <= lastRow; row += 1) {
      mixLine(
        {
          values: picture.data,
          offset: row * picture.width * CHANNELS + channel,
          stride: CHANNELS,
        },
        columns,
        { values: narrowed, offset: (row - firstRow) * width, stride: 1 }
      );
    }
    const from = plane * planeSize;
    for (let column = 0; column < width; column += 1) {
      mixLine(
        {
          values: narrowed,
          offset: column - firstRow * width,
          stride: width,
        },
        rows,
        { values: data, offset: from + column, stride: width }
      );
    }
    const mean = scaling.mean[plane];
    const spread = scaling.spread[plane];
    for (let at = from; at < from + planeSize; at += 1) {
      data[at] = (data[at] / 255 - mean) / spread;
    }
  }
  return { data, width, height };
};

/** The same planes with zeros on their right, up to `width`. */
export const padRight = (planes: Planes, width: number): Planes => {
  if (width <= planes.width) {
    return planes;
  }
  const { height } = planes;
  const rows = height * BLUE_GREEN_RED.length;
  const data = new Float32Array(width * rows);
  for (let row = 0; row < rows; row += 1) {
    const from = row * planes.width;
    data.set(planes.data.subarray(from, from + planes.width), row * width);
  }
  return { data, width, height };
};
