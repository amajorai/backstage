// Words that come, stay a few seconds and go: titles and lower thirds.
// Here only from what the text finder read; how long they really stay is
// refined with the stills in between (`title-mark.ts`). Pure.

import { median } from "@/studio/references/measure/numbers";
import {
  isLikeSize,
  isSameText,
  type TextBlock,
  type TextStill,
  toBlocks,
} from "@/studio/references/measure/text-lines";

export interface TitleTrack {
  /** As it was read with the most confidence. */
  block: TextBlock;
  /** Indexes of the first and last still that show it. */
  first: number;
  last: number;
  /** Other lines in the same stills, captions and fixed text left out. */
  around: number;
}

const MOST_LINES = 4;
const MOST_WORDS = 14;
const LEAST_LETTERS = 3;
/** A name and the smaller job under it are one title. */
const LINE_SIZES = 2.6;
/** From this many other lines on, the picture is a page of text. */
const PAGE_LINES = 8;
const PAGE_TIMES = 2;
const SAME_PLACE = 0.03;
/** Height of the finder's box against the shorter side of the frame. */
const LEAST_HEIGHT = 0.033;

export const biggestLine = (block: TextBlock): number =>
  Math.max(...block.lines.map((line) => line.height));

const sureness = (block: TextBlock): number =>
  Math.min(...block.lines.map((line) => line.confidence));

const couldBeTitle = (
  block: TextBlock,
  others: TextStill["lines"],
  leastHeight: number
): boolean => {
  const biggest = biggestLine(block);
  const isPage = others.length >= PAGE_LINES;
  return (
    block.lines.length <= MOST_LINES &&
    block.words.length <= MOST_WORDS &&
    block.words.join("").length >= LEAST_LETTERS &&
    biggest >= leastHeight &&
    (!isPage ||
      biggest >= median(others.map((line) => line.height)) * PAGE_TIMES)
  );
};

const isSameBlock = (a: TextBlock, b: TextBlock): boolean =>
  Math.abs(a.centerX - b.centerX) <= SAME_PLACE &&
  Math.abs(a.centerY - b.centerY) <= SAME_PLACE &&
  isLikeSize(biggestLine(a), biggestLine(b), 1.35) &&
  isSameText(a.words, b.words);

/**
 * `stills` come without fixed text and without captions, in time order.
 * `heightScale` is the frame height over its shorter side.
 */
export const trackTitles = (
  stills: readonly TextStill[],
  heightScale: number
): TitleTrack[] => {
  const tracks: TitleTrack[] = [];
  for (const [index, { lines }] of stills.entries()) {
    for (const block of toBlocks(lines, LINE_SIZES)) {
      const others = lines.filter((line) => !block.lines.includes(line));
      if (!couldBeTitle(block, others, LEAST_HEIGHT / heightScale)) {
        continue;
      }
      // The finder may miss it once in between.
      const track = tracks.find(
        (entry) => index - entry.last <= 2 && isSameBlock(entry.block, block)
      );
      if (!track) {
        tracks.push({
          block,
          first: index,
          last: index,
          around: others.length,
        });
        continue;
      }
      track.last = index;
      track.around = Math.max(track.around, others.length);
      if (sureness(block) > sureness(track.block)) {
        track.block = block;
      }
    }
  }
  return tracks;
};

/** Whether the words are there at one moment. */
export interface TitleCheck {
  atMs: number;
  present: boolean;
}

export interface TitleStay {
  /** Times of the stills that show it, in order. */
  times: number[];
  durationMs: number;
}

/**
 * How long a title stays: from its first to its last still, and half of the
 * way to the stills without it. `knownMs` is a moment it was read at.
 */
export const stayOf = (
  checks: readonly TitleCheck[],
  knownMs: number,
  videoMs: number
): TitleStay => {
  const ordered = [...checks].sort((a, b) => a.atMs - b.atMs);
  const before = ordered
    .filter((check) => check.atMs < knownMs && !check.present)
    .at(-1);
  const after = ordered.find((check) => check.atMs > knownMs && !check.present);
  const startMs = before?.atMs ?? 0;
  const endMs = after?.atMs ?? videoMs;
  const times = [
    ...new Set([
      knownMs,
      ...ordered
        .filter(
          ({ atMs, present }) => present && atMs >= startMs && atMs <= endMs
        )
        .map((check) => check.atMs),
    ]),
  ].sort((a, b) => a - b);
  const first = times[0];
  const last = times.at(-1) ?? first;
  const lead = before ? (first - startMs) / 2 : first;
  const tail = after ? (endMs - last) / 2 : videoMs - last;
  return { times, durationMs: Math.round(last - first + lead + tail) };
};
