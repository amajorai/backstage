// The whole way from a picture to its lines of words, without knowing what
// runs the models: the worker and the tests each bring their own.

import type { TextBox } from "@/studio/references/text-finder";
import {
  DETECTION_SCALING,
  detectionSize,
  findAreas,
} from "@/studio/references/text-finder/find-areas";
import { joinLines } from "@/studio/references/text-finder/join-lines";
import {
  type Area,
  type Picture,
  type Planes,
  toPlanes,
} from "@/studio/references/text-finder/picture";
import {
  cutLine,
  decodeLetters,
  type LetterScores,
} from "@/studio/references/text-finder/read-letters";

export interface TextModels {
  /** For every pixel, how likely it is part of a word. */
  detect: (picture: Planes) => Promise<Float32Array>;
  recognise: (line: Planes) => Promise<LetterScores>;
  /** What the places in the answer of `recognise` stand for. */
  characters: readonly string[];
}

/**
 * A page full of small print would take seconds, and nobody reads that in a
 * video: only the highest lines are read then.
 */
const MOST_LINES = 40;

const highestLines = (lines: Area[]): Area[] => {
  if (lines.length <= MOST_LINES) {
    return lines;
  }
  const heights = lines
    .map((line) => line.bottom - line.top)
    .sort((a, b) => b - a);
  const least = heights[MOST_LINES - 1];
  return lines
    .filter((line) => line.bottom - line.top >= least)
    .slice(0, MOST_LINES);
};

/**
 * The words in a picture, one box per line, from top to bottom. `pause` is
 * called before every run of a model and throws when the job was stopped.
 */
export const readStill = async (
  picture: Picture,
  models: TextModels,
  pause: () => Promise<void>
): Promise<TextBox[]> => {
  const { width, height } = picture;
  if (width < 1 || height < 1) {
    return [];
  }
  await pause();
  const size = detectionSize(picture);
  const whole: Area = { left: 0, top: 0, right: width, bottom: height };
  const likely = await models.detect(
    toPlanes(picture, whole, size, DETECTION_SCALING)
  );
  const areas = findAreas({ data: likely, ...size }, picture);
  const boxes: TextBox[] = [];
  for (const line of highestLines(joinLines(areas))) {
    await pause();
    const scores = await models.recognise(cutLine(picture, line));
    const { text, confidence } = decodeLetters(scores, models.characters);
    if (text !== "") {
      boxes.push({
        text,
        confidence,
        x: line.left / width,
        y: line.top / height,
        width: (line.right - line.left) / width,
        height: (line.bottom - line.top) / height,
      });
    }
  }
  return boxes;
};
