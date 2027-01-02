// The words the text finder saw, made comparable: the same words read twice
// are rarely read letter by letter the same. Lines under each other become
// one block. Places are fractions of the frame, as in `TextBox`. Pure.

import type { FrameSample } from "@/studio/lib/native-reference";
import { mean, median } from "@/studio/references/measure/numbers";
import type { TextBox } from "@/studio/references/text-finder";

/** The words of one still. */
export interface TextStill {
  frame: FrameSample;
  lines: TextBox[];
}

/** Lines right under each other, in reading order. */
export interface TextBlock {
  lines: TextBox[];
  centerX: number;
  centerY: number;
  left: number;
  /** Usual height of its lines. */
  lineHeight: number;
  words: string[];
}

const LEAST_CONFIDENCE = 0.5;
const SAME_TEXT = 0.7;
const NOT_A_LETTER = /[^\p{L}\p{N}]+/gu;
const SPACE = /\s+/;

/** Words in small letters without punctuation. */
export const wordsOf = (text: string): string[] =>
  text
    .split(SPACE)
    .map((word) => word.toLocaleLowerCase().replace(NOT_A_LETTER, ""))
    .filter((word) => word.length > 0);

/** Least number of letters to change to make `b` out of `a`. */
const editDistance = (a: string, b: string): number => {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      next.push(
        Math.min(
          row[j] + 1,
          next[j - 1] + 1,
          row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
        )
      );
    }
    row = next;
  }
  return row[b.length];
};

/** 1 for the same text, 0 for nothing in common. */
export const textLikeness = (a: string, b: string): number => {
  const longest = Math.max(a.length, b.length);
  return longest === 0 ? 1 : 1 - editDistance(a, b) / longest;
};

export const isSameText = (
  a: readonly string[],
  b: readonly string[]
): boolean => textLikeness(a.join(" "), b.join(" ")) >= SAME_TEXT;

/** Whether `longer` starts with the words of `shorter` and adds some. */
export const addsWords = (
  shorter: readonly string[],
  longer: readonly string[]
): boolean =>
  shorter.length > 0 &&
  longer.length > shorter.length &&
  shorter.every((word, index) => textLikeness(word, longer[index]) >= 0.6);

/** Leaves out what the finder was not sure of. */
export const readableLines = (lines: readonly TextBox[]): TextBox[] =>
  lines.filter(
    (line) =>
      line.confidence >= LEAST_CONFIDENCE &&
      line.width > 0 &&
      line.height > 0 &&
      wordsOf(line.text).length > 0
  );

export const centreX = (line: TextBox): number => line.x + line.width / 2;
export const centreY = (line: TextBox): number => line.y + line.height / 2;

export const isLikeSize = (a: number, b: number, most: number): boolean =>
  Math.max(a, b) <= Math.min(a, b) * most;

const toBlock = (lines: TextBox[]): TextBlock => {
  const left = Math.min(...lines.map((line) => line.x));
  const right = Math.max(...lines.map((line) => line.x + line.width));
  const top = Math.min(...lines.map((line) => line.y));
  const bottom = Math.max(...lines.map((line) => line.y + line.height));
  return {
    lines,
    left,
    centerX: (left + right) / 2,
    centerY: (top + bottom) / 2,
    lineHeight: median(lines.map((line) => line.height)),
    words: lines.flatMap((line) => wordsOf(line.text)),
  };
};

/** Whether `line` belongs under `above`: close, as big, and in one column. */
const isNextLine = (
  above: TextBox,
  line: TextBox,
  mostSizes: number
): boolean => {
  const gap = line.y - (above.y + above.height);
  const overlap =
    Math.min(above.x + above.width, line.x + line.width) -
    Math.max(above.x, line.x);
  const height = Math.max(above.height, line.height);
  return (
    gap < height * 0.8 &&
    gap > -height * 0.5 &&
    overlap > 0 &&
    isLikeSize(above.height, line.height, mostSizes)
  );
};

/**
 * Groups the lines of one still into blocks. Inside a block no line is more
 * than `mostSizes` times as high as the next.
 */
export const toBlocks = (
  lines: readonly TextBox[],
  mostSizes = 1.5
): TextBlock[] => {
  const groups: TextBox[][] = [];
  for (const line of [...lines].sort((a, b) => a.y - b.y)) {
    const group = groups.find((entry) => {
      const last = entry.at(-1);
      return last !== undefined && isNextLine(last, line, mostSizes);
    });
    if (group) {
      group.push(line);
    } else {
      groups.push([line]);
    }
  }
  return groups.map(toBlock);
};

/** Average place of blocks, to compare others with. */
export const blockPlace = (
  blocks: readonly TextBlock[]
): Pick<TextBlock, "centerX" | "centerY" | "left" | "lineHeight"> => ({
  centerX: mean(blocks.map((block) => block.centerX)),
  centerY: median(blocks.map((block) => block.centerY)),
  left: median(blocks.map((block) => block.left)),
  lineHeight: median(blocks.map((block) => block.lineHeight)),
});
