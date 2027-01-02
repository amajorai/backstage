// One line of words for the recognition model (PP-OCR, CTC), and its answer
// back into letters. Pure.

import {
  type Area,
  type Picture,
  type Planes,
  padRight,
  type Scaling,
  toPlanes,
} from "@/studio/references/text-finder/picture";

const LINE_SCALING: Scaling = {
  mean: [0.5, 0.5, 0.5],
  spread: [0.5, 0.5, 0.5],
};
/** The one height the model takes. */
const LINE_HEIGHT = 48;
/** It learned from lines at least this wide; shorter ones are filled up. */
const LEAST_WIDTH = 320;
const MOST_WIDTH = 3200;

const LINE_BREAK = /\r?\n/;

/** Cuts one line out of the picture, as the model takes it. */
export const cutLine = (picture: Picture, area: Area): Planes => {
  const ratio = (area.right - area.left) / (area.bottom - area.top);
  const width = Math.min(
    MOST_WIDTH,
    Math.max(1, Math.ceil(LINE_HEIGHT * ratio))
  );
  const line = toPlanes(
    picture,
    area,
    { width, height: LINE_HEIGHT },
    LINE_SCALING
  );
  return padRight(line, LEAST_WIDTH);
};

/**
 * What every place in the model's answer stands for, from the list that
 * comes with it: first "no letter", then the list, then a space.
 */
export const parseCharacters = (list: string): string[] => [
  "",
  ...list.split(LINE_BREAK).filter((character) => character !== ""),
  " ",
];

/** For every step over the line, how likely each character is. */
export interface LetterScores {
  data: Float32Array;
  steps: number;
}

export interface ReadLine {
  text: string;
  /** Average over the letters, 0 to 1. */
  confidence: number;
}

/** The most likely character of one step. */
const likeliestAt = (
  { data }: LetterScores,
  step: number,
  characters: number
): number => {
  const from = step * characters;
  let best = 0;
  for (let index = 1; index < characters; index += 1) {
    if (data[from + index] > data[from + best]) {
      best = index;
    }
  }
  return best;
};

/**
 * Takes the likeliest character of every step. The same one in a row is one
 * letter; a real double letter has a "no letter" between.
 */
export const decodeLetters = (
  scores: LetterScores,
  characters: readonly string[]
): ReadLine => {
  const letters: string[] = [];
  let sum = 0;
  let previous = 0;
  for (let step = 0; step < scores.steps; step += 1) {
    const index = likeliestAt(scores, step, characters.length);
    if (index !== 0 && index !== previous) {
      letters.push(characters[index]);
      sum += scores.data[step * characters.length + index];
    }
    previous = index;
  }
  return {
    text: letters.join("").trim(),
    confidence: letters.length === 0 ? 0 : sum / letters.length,
  };
};
