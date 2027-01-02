// How the words of a caption come in, from runs of stills an eighth of a
// second apart: a line at once, one word in place of the last, or word by
// word with the earlier ones kept. Pure.

import { median, quantile } from "@/studio/references/measure/numbers";
import {
  addsWords,
  isSameText,
  type TextBlock,
} from "@/studio/references/measure/text-lines";
import type { CaptionReveal } from "@/studio/types";

/** The caption in each still of one run; null where there was none. */
export type CaptionRun = readonly (TextBlock | null)[];

export interface RevealFinding {
  reveal: CaptionReveal;
  wordsPerLine: number;
  confidence: number;
}

export interface RevealSteps {
  /** Words were added to the ones there. */
  grown: number;
  /** Other words took the place of the old ones. */
  replaced: number;
}

const SPACE = /\s+/;

/** How often the words changed from one still to the next. */
export const countSteps = (runs: readonly CaptionRun[]): RevealSteps => {
  const steps: RevealSteps = { grown: 0, replaced: 0 };
  for (const run of runs) {
    let previous: TextBlock | null = null;
    for (const block of run) {
      // A miss of the finder says nothing; compare with the last one seen.
      if (!block) {
        continue;
      }
      if (previous && addsWords(previous.words, block.words)) {
        steps.grown += 1;
      } else if (previous && !isSameText(previous.words, block.words)) {
        steps.replaced += 1;
      }
      previous = block;
    }
  }
  return steps;
};

const lineLengths = (blocks: readonly TextBlock[]): number[] =>
  blocks.flatMap((block) =>
    block.lines.map((line) => line.text.trim().split(SPACE).length)
  );

/** `spread` are the captions of the stills over the whole video. */
export const findReveal = (
  spread: readonly TextBlock[],
  runs: readonly CaptionRun[]
): RevealFinding => {
  const { grown, replaced } = countSteps(runs);
  const seen = [
    ...spread,
    ...runs.flat().filter((block): block is TextBlock => block !== null),
  ];
  const perLine = lineLengths(seen);
  const perBlock = seen.map((block) => block.words.length);
  const changes = grown + replaced;
  const evidence = Math.min(1, changes / 5);
  if (grown >= 2 && grown >= replaced * 0.8) {
    return {
      reveal: "build",
      // Most stills show a line that is still growing.
      wordsPerLine: Math.max(1, Math.round(quantile(perLine, 0.85))),
      confidence: 0.55 + 0.4 * evidence,
    };
  }
  const wordsPerLine = Math.max(1, Math.round(median(perLine)));
  const isSingle = median(perBlock) <= 1 && quantile(perBlock, 0.8) <= 2;
  return {
    reveal: isSingle ? "word" : "line",
    wordsPerLine,
    confidence: 0.5 + 0.4 * evidence,
  };
};
