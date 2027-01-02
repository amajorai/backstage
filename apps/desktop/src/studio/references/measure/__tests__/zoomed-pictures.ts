// One picture, seen from closer or further, for the tests of the zooms.

import {
  type GreyStill,
  greyCopy,
} from "@/studio/references/measure/picture-scale";
import { createImage, HEIGHT, WIDTH } from "./synthetic";

const WAVES = [
  { x: 0.045, y: 0, height: 40 },
  { x: 0, y: 0.06, height: 30 },
  { x: 0.03, y: 0.03, height: 25 },
  { x: 0.11, y: -0.07, height: 15 },
];

interface View {
  size?: number;
  /** Where it closes in on, fractions of the picture. */
  focusX?: number;
  focusY?: number;
  /** Slid to the side, fraction of the width. */
  slide?: number;
}

export const seenFrom = (
  seed: number,
  { size = 1, focusX = 0.5, focusY = 0.5, slide = 0 }: View = {}
): GreyStill =>
  greyCopy(
    createImage((x, y) => {
      const left = focusX * WIDTH;
      const top = focusY * HEIGHT;
      const fromX = left + (x - left) / size + slide * WIDTH;
      const fromY = top + (y - top) / size;
      const grey = WAVES.reduce(
        (sum, wave, index) =>
          sum +
          wave.height *
            Math.sin(fromX * wave.x + fromY * wave.y + seed * (index + 1.7)),
        120
      );
      return [grey, grey, grey];
    })
  );
