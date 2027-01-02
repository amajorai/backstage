// A quick way to tell whether the same words are still on screen, without
// reading them again: some pixels inside the letters keep the colour of the
// letters, and some right between them don't have it. Pure.

import {
  guessLetterColour,
  SAME_PAINT,
  scanLine,
} from "@/studio/references/measure/line-scan";
import { spreadOver } from "@/studio/references/measure/numbers";
import {
  clipRect,
  colourDistance,
  type Pixels,
  pixelAt,
  type Rgb,
} from "@/studio/references/measure/pixels";
import type { TextBox } from "@/studio/references/text-finder";

type Point = readonly [x: number, y: number];

export interface TitleMark {
  colour: Rgb;
  letters: Point[];
  between: Point[];
}

const MOST_POINTS = 200;
const LEAST_POINTS = 20;
const STILL_THERE = 0.75;
const MOST_BETWEEN = 0.4;

/** Null when the letters can't be told from the picture. */
export const markTitle = (
  image: Pixels,
  line: TextBox,
  free: { above: boolean; below: boolean }
): TitleMark | null => {
  const guess = guessLetterColour(scanLine(image, line, free));
  if (!guess) {
    return null;
  }
  const { colour } = guess;
  const box = clipRect(
    {
      left: line.x * image.width,
      top: line.y * image.height,
      right: (line.x + line.width) * image.width,
      bottom: (line.y + line.height) * image.height,
    },
    image.width,
    image.height
  );
  const letters: Point[] = [];
  const between: Point[] = [];
  for (let y = box.top; y < box.bottom; y += 1) {
    for (let x = box.left; x < box.right; x += 1) {
      const away = colourDistance(pixelAt(image, x, y), colour);
      if (away < SAME_PAINT * 0.6) {
        letters.push([x, y]);
      } else if (away > SAME_PAINT * 1.3) {
        between.push([x, y]);
      }
    }
  }
  return letters.length < LEAST_POINTS || between.length < LEAST_POINTS
    ? null
    : {
        colour,
        letters: spreadOver(letters, MOST_POINTS),
        between: spreadOver(between, MOST_POINTS),
      };
};

/** Whether a still of the same size shows the marked words. */
export const showsMark = (image: Pixels, mark: TitleMark): boolean => {
  const share = (points: readonly Point[]) =>
    points.filter(
      ([x, y]) =>
        x < image.width &&
        y < image.height &&
        colourDistance(pixelAt(image, x, y), mark.colour) < SAME_PAINT
    ).length / points.length;
  return (
    share(mark.letters) >= STILL_THERE && share(mark.between) <= MOST_BETWEEN
  );
};
