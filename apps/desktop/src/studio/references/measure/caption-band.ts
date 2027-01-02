// Which of the words on screen are captions: a line or two at one height,
// in the middle, with other words every few seconds. The lines of a page
// that scrolls or a list also change, but there are many of them, and they
// are no bigger than what is around them. Pure.

import { deviation, mean, median } from "@/studio/references/measure/numbers";
import {
  blockPlace,
  isLikeSize,
  isSameText,
  type TextBlock,
  type TextStill,
  toBlocks,
} from "@/studio/references/measure/text-lines";

export interface CaptionSighting {
  /** Index of the still. */
  still: number;
  block: TextBlock;
}

export interface CaptionBand {
  centerX: number;
  centerY: number;
  left: number;
  lineHeight: number;
  sightings: CaptionSighting[];
  /** Share of the stills with captions. */
  coverage: number;
  /** How much it looks like captions and nothing else, 0 to 1. */
  confidence: number;
}

const MOST_LINES = 3;
const MOST_WORDS = 20;
const LEAST_COVERAGE = 0.12;
const LEAST_SIGHTINGS = 3;
/** Words that stay longer than this are a title. */
const LONGEST_STAY_MS = 8000;
/** From this many other lines on, the picture is a page of text. */
const PAGE_LINES = 8;
const TRIES = 8;

type Place = Pick<CaptionBand, "centerX" | "centerY" | "left" | "lineHeight">;

/**
 * Whether a block sits where the captions are, at their size: on the same
 * middle, or on the same left edge when its words are still coming in.
 */
export const isInBand = (place: Place, block: TextBlock): boolean =>
  block.lines.length <= MOST_LINES &&
  Math.abs(block.centerY - place.centerY) <= place.lineHeight * 1.3 + 0.015 &&
  (Math.abs(block.centerX - place.centerX) <= 0.07 ||
    Math.abs(block.left - place.left) <= 0.02) &&
  isLikeSize(block.lineHeight, place.lineHeight, 1.5);

interface TextChanges {
  texts: number;
  /** Times other words were there in the very next still. */
  followed: number;
  longestMs: number;
  usualMs: number;
}

/** How long the same words stay, and how often they are others. */
const readChanges = (
  sightings: readonly CaptionSighting[],
  stills: readonly TextStill[]
): TextChanges => {
  const stays: number[] = [];
  let texts = 0;
  let followed = 0;
  let startMs = 0;
  let previous: CaptionSighting | null = null;
  for (const sighting of sightings) {
    const atMs = stills[sighting.still].frame.atMs;
    const isSame =
      previous !== null &&
      isSameText(previous.block.words, sighting.block.words);
    if (!isSame) {
      texts += 1;
      followed += previous?.still === sighting.still - 1 ? 1 : 0;
      startMs = atMs;
      stays.push(0);
    }
    stays[stays.length - 1] = atMs - startMs;
    previous = sighting;
  }
  return {
    texts,
    followed,
    longestMs: Math.max(0, ...stays),
    usualMs: mean(stays),
  };
};

/** Lines in the same stills that are not the captions. */
const linesAround = (
  sightings: readonly CaptionSighting[],
  stills: readonly TextStill[]
): { count: number; height: number } => {
  const others = sightings.map(({ still, block }) =>
    stills[still].lines.filter((line) => !block.lines.includes(line))
  );
  return {
    count: median(others.map((lines) => lines.length)),
    height: median(others.flat().map((line) => line.height)),
  };
};

const judgeBand = (
  sightings: readonly CaptionSighting[],
  stills: readonly TextStill[]
): CaptionBand | null => {
  const coverage = sightings.length / stills.length;
  if (sightings.length < LEAST_SIGHTINGS || coverage < LEAST_COVERAGE) {
    return null;
  }
  const blocks = sightings.map((sighting) => sighting.block);
  const place = blockPlace(blocks);
  const changes = readChanges(sightings, stills);
  const around = linesAround(sightings, stills);
  const isPage = around.count >= PAGE_LINES;
  const isCentred =
    Math.abs(place.centerX - 0.5) <= 0.12 &&
    deviation(blocks.map((block) => block.centerX)) <= 0.05;
  const isLeft = deviation(blocks.map((block) => block.left)) <= 0.02;
  const stands = !isPage || place.lineHeight >= around.height * 1.3;
  const isCaption =
    changes.texts >= LEAST_SIGHTINGS &&
    // Name tags change too, but with a gap in between.
    changes.followed >= (isCentred ? 2 : 4) &&
    changes.longestMs <= LONGEST_STAY_MS * 1.5 &&
    changes.usualMs <= LONGEST_STAY_MS / 2 &&
    median(blocks.map((block) => block.words.length)) <= MOST_WORDS &&
    stands &&
    (isCentred || (isLeft && !isPage && around.count <= 2));
  if (!isCaption) {
    return null;
  }
  const confidence =
    0.45 +
    0.2 * Math.min(1, sightings.length / 10) +
    0.15 * Math.min(1, coverage / 0.5) +
    (isCentred ? 0.15 : 0) -
    (isPage ? 0.1 : 0);
  return { ...place, sightings: [...sightings], coverage, confidence };
};

/**
 * The blocks that could be captions. On a page full of text only the big
 * ones, which also keeps the search short.
 */
const candidates = (
  still: TextStill,
  index: number,
  all: TextStill
): CaptionSighting[] => {
  const isPage = all.lines.length > PAGE_LINES;
  const usual = median(all.lines.map((line) => line.height));
  return toBlocks(still.lines)
    .filter(
      (block) =>
        block.lines.length <= MOST_LINES &&
        (!isPage || block.lineHeight >= usual * 1.3)
    )
    .map((block) => ({ still: index, block }));
};

/** One block per still: the one closest to the place. */
const gather = (
  place: Place,
  blocks: readonly CaptionSighting[]
): CaptionSighting[] => {
  const nearest = new Map<number, CaptionSighting>();
  const distance = ({ block }: CaptionSighting) =>
    Math.abs(block.centerY - place.centerY) +
    Math.abs(block.centerX - place.centerX);
  for (const sighting of blocks) {
    const known = nearest.get(sighting.still);
    if (
      isInBand(place, sighting.block) &&
      (!known || distance(sighting) < distance(known))
    ) {
      nearest.set(sighting.still, sighting);
    }
  }
  return [...nearest.values()].sort((a, b) => a.still - b.still);
};

/**
 * The captions of a video, from stills spread over it, in time order.
 * `stills` come without the fixed text; `allStills` are the same ones with
 * it, which tells how full the picture is.
 */
export const findCaptionBand = (
  stills: readonly TextStill[],
  allStills: readonly TextStill[]
): CaptionBand | null => {
  let left: CaptionSighting[] = stills.flatMap((still, index) =>
    candidates(still, index, allStills[index])
  );
  let best: CaptionBand | null = null;
  for (let round = 0; round < TRIES && left.length > 0; round += 1) {
    let group: CaptionSighting[] = [];
    for (const { block } of left) {
      const members = gather(block, left);
      if (members.length > group.length) {
        group = members;
      }
    }
    const band = judgeBand(group, allStills);
    if (band && band.confidence > (best?.confidence ?? 0)) {
      best = band;
    }
    const used = new Set(group);
    left = left.filter((sighting) => !used.has(sighting));
  }
  return best;
};
