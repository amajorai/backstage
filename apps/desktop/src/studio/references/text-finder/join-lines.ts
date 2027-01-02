// One area per line of words: the detection model often gives the words of a
// wide or bold line one by one. Pure.

import type { Area } from "@/studio/references/text-finder/picture";

/** Share of the lower of two words that the other one has to cover. */
const LEAST_SHARED_HEIGHT = 0.6;
/** "on" next to "Type" is lower, but not by more than this. */
const MOST_TIMES_HIGHER = 2;
/** Widest space between two words, in heights of the higher one. */
const WIDEST_SPACE = 0.7;

const heightOf = (area: Area): number => area.bottom - area.top;

const isSameLine = (line: Area, next: Area): boolean => {
  const lower = Math.min(heightOf(line), heightOf(next));
  const higher = Math.max(heightOf(line), heightOf(next));
  const shared =
    Math.min(line.bottom, next.bottom) - Math.max(line.top, next.top);
  return (
    shared >= lower * LEAST_SHARED_HEIGHT &&
    higher <= lower * MOST_TIMES_HIGHER &&
    next.left - line.right <= higher * WIDEST_SPACE
  );
};

/** How far the middles of two areas are apart, up and down. */
const offsetOf = (a: Area, b: Area): number =>
  Math.abs(a.top + a.bottom - b.top - b.bottom) / 2;

/** Joins the words of a line; gives the lines from top to bottom. */
export const joinLines = (areas: readonly Area[]): Area[] => {
  const lines: Area[] = [];
  for (const area of [...areas].sort((a, b) => a.left - b.left)) {
    const [line] = lines
      .filter((entry) => isSameLine(entry, area))
      .sort((a, b) => offsetOf(a, area) - offsetOf(b, area));
    if (line) {
      line.top = Math.min(line.top, area.top);
      line.right = Math.max(line.right, area.right);
      line.bottom = Math.max(line.bottom, area.bottom);
    } else {
      lines.push({ ...area });
    }
  }
  return lines.sort((a, b) => a.top - b.top || a.left - b.left);
};
