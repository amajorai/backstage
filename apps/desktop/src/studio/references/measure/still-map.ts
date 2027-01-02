// What stays and what moves over the whole video, pixel by pixel, from a
// few stills spread over it: the usual colour, how often a pixel has it, and
// how often there is an edge. A border and the outline of a camera picture
// stay; the picture inside moves. Pure.

import {
  lumaOf,
  type Pixels,
  type Rgb,
} from "@/studio/references/measure/pixels";

export interface StillMap {
  width: number;
  height: number;
  frames: readonly Pixels[];
  /** Usual red, green, blue of every pixel. */
  usual: Uint8ClampedArray;
  /** Share of the stills in which the pixel has its usual colour. */
  still: Float32Array;
  /** Share of the stills with an edge at the pixel. */
  edge: Float32Array;
}

/** Stills the map is made from; more cost time and add little. */
export const MAP_STILLS = 20;
/** JPEG noise stays under this. */
const SAME_COLOUR = 12;
const EDGE_STEP = 24;

/** An empty map of stills that all have the size of the first. */
export const createStillMap = (frames: readonly Pixels[]): StillMap => {
  const { width, height } = frames[0];
  return {
    width,
    height,
    frames: frames.filter(
      (frame) => frame.width === width && frame.height === height
    ),
    usual: new Uint8ClampedArray(width * height * 3),
    still: new Float32Array(width * height),
    edge: new Float32Array(width * height),
  };
};

/** Index of the still with the middle brightness at one pixel. */
const middleStill = (lumas: Float32Array, order: Uint8Array): number => {
  for (let index = 0; index < order.length; index += 1) {
    const value = lumas[index];
    let at = index;
    while (at > 0 && lumas[order[at - 1]] > value) {
      order[at] = order[at - 1];
      at -= 1;
    }
    order[at] = index;
  }
  return order[Math.floor(order.length / 2)];
};

const lumaIn = (data: Uint8ClampedArray, at: number): number =>
  lumaOf(data[at], data[at + 1], data[at + 2]);

const isEdge = (frame: Pixels, x: number, y: number): boolean => {
  const { data, width, height } = frame;
  if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
    return false;
  }
  const at = (y * width + x) * 4;
  const across = Math.abs(lumaIn(data, at + 4) - lumaIn(data, at - 4));
  const down = Math.abs(
    lumaIn(data, at + width * 4) - lumaIn(data, at - width * 4)
  );
  return across + down > EDGE_STEP;
};

/** Fills the rows from `fromRow` up to `toRow`, so a caller can pause. */
export const fillStillMap = (
  map: StillMap,
  fromRow: number,
  toRow: number
): void => {
  const { frames, width, usual, still, edge } = map;
  const count = frames.length;
  const lumas = new Float32Array(count);
  const order = new Uint8Array(count);
  for (let y = fromRow; y < Math.min(toRow, map.height); y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = y * width + x;
      const at = pixel * 4;
      let edges = 0;
      for (let index = 0; index < count; index += 1) {
        lumas[index] = lumaIn(frames[index].data, at);
        edges += isEdge(frames[index], x, y) ? 1 : 0;
      }
      const middle = frames[middleStill(lumas, order)].data;
      const red = middle[at];
      const green = middle[at + 1];
      const blue = middle[at + 2];
      let same = 0;
      for (const { data } of frames) {
        const isSame =
          Math.abs(data[at] - red) <= SAME_COLOUR &&
          Math.abs(data[at + 1] - green) <= SAME_COLOUR &&
          Math.abs(data[at + 2] - blue) <= SAME_COLOUR;
        same += isSame ? 1 : 0;
      }
      usual[pixel * 3] = red;
      usual[pixel * 3 + 1] = green;
      usual[pixel * 3 + 2] = blue;
      still[pixel] = same / count;
      edge[pixel] = edges / count;
    }
  }
};

/** The whole map at once. */
export const buildStillMap = (frames: readonly Pixels[]): StillMap => {
  const map = createStillMap(frames);
  fillStillMap(map, 0, map.height);
  return map;
};

export const usualAt = (map: StillMap, x: number, y: number): Rgb => {
  const at = (y * map.width + x) * 3;
  return [map.usual[at], map.usual[at + 1], map.usual[at + 2]];
};
