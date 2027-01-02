// Words that are simply part of the picture: a channel name, a watermark,
// the menus of a screen recording. They stay in one place with the same
// words for a large part of the video. Pure.

import {
  centreX,
  centreY,
  isLikeSize,
  isSameText,
  type TextStill,
  wordsOf,
} from "@/studio/references/measure/text-lines";
import type { TextBox } from "@/studio/references/text-finder";

/** One line of words followed over the stills it was seen in. */
export interface TextTrack {
  words: string[];
  line: TextBox;
  /** Indexes of the stills. */
  seen: number[];
}

const SAME_PLACE = 0.02;
const LONG_MS = 15_000;

const isSameLine = (
  track: Pick<TextTrack, "words" | "line">,
  line: TextBox,
  words: readonly string[]
): boolean =>
  Math.abs(centreX(track.line) - centreX(line)) <= SAME_PLACE &&
  Math.abs(centreY(track.line) - centreY(line)) <= SAME_PLACE &&
  isLikeSize(track.line.height, line.height, 1.35) &&
  isSameText(track.words, words);

/** Every line with the stills that show it in the same place. */
export const trackText = (stills: readonly TextStill[]): TextTrack[] => {
  const tracks: TextTrack[] = [];
  for (const [index, still] of stills.entries()) {
    for (const line of still.lines) {
      const words = wordsOf(line.text);
      const track = tracks.find((entry) => isSameLine(entry, line, words));
      if (!track) {
        tracks.push({ words, line, seen: [index] });
      } else if (track.seen.at(-1) !== index) {
        track.seen.push(index);
      }
    }
  }
  return tracks;
};

/** The lines that stay for a large part of the video. */
export const findFixedText = (
  stills: readonly TextStill[],
  durationMs: number
): TextTrack[] => {
  const needed = Math.min(
    Math.max(LONG_MS, durationMs * 0.25),
    durationMs * 0.6
  );
  return trackText(stills).filter((track) => {
    const first = track.seen[0];
    const last = track.seen.at(-1) ?? first;
    const filled = track.seen.length / (last - first + 1);
    // A short word comes back in captions, at the same place by chance.
    const isLongText = track.words.join("").length >= 6;
    return (
      track.seen.length >= 3 &&
      stills[last].frame.atMs - stills[first].frame.atMs >= needed &&
      filled >= (isLongText ? 0.25 : 0.5)
    );
  });
};

export const isFixedLine = (
  fixed: readonly TextTrack[],
  line: TextBox
): boolean => {
  const words = wordsOf(line.text);
  return fixed.some((track) => isSameLine(track, line, words));
};
