// Titles and lower thirds put together from where they were read, how long
// they stay and how they look. Words that are part of the picture (a sign, a
// slide, a page) are left out: what is around those stays as still as the
// words themselves. Pure.

import type { FrameSample } from "@/studio/lib/native-reference";
import { momentsAt } from "@/studio/references/measure/moments";
import { roundTo } from "@/studio/references/measure/numbers";
import { toHex } from "@/studio/references/measure/pixels";
import type { TextLook } from "@/studio/references/measure/text-look";
import type {
  TitleStay,
  TitleTrack,
} from "@/studio/references/measure/title-track";
import {
  HOOK_MS,
  type Measured,
  type TitleFinding,
} from "@/studio/references/types";

export const MOST_TITLES = 8;
const LONGEST_MS = 15_000;
const SHORTEST_MS = 700;
const LEAST_SIZE = 0.03;
const BIG_SIZE = 0.065;
/** With more words than this around it, a still picture is a slide. */
const CARD_LINES = 2;

export interface TitleCandidate {
  track: TitleTrack;
  stay: TitleStay;
  /** Null when its letters could not be told from the picture. */
  look: TextLook | null;
  /** The picture around it changes while it stays. */
  moves: boolean;
}

const measureTitle = (
  { track, stay, look, moves }: TitleCandidate,
  frames: readonly FrameSample[]
): Measured<TitleFinding> | null => {
  if (!look || look.size < LEAST_SIZE || stay.times.length < 2) {
    return null;
  }
  if (stay.durationMs > LONGEST_MS || stay.durationMs < SHORTEST_MS) {
    return null;
  }
  const opening = stay.times[0] < HOOK_MS;
  const isBig = look.size >= BIG_SIZE;
  const isCard = (opening || isBig) && track.around <= CARD_LINES;
  if (!(moves || isCard)) {
    return null;
  }
  const sure =
    0.45 +
    (moves ? 0.2 : 0) +
    (stay.times.length >= 3 ? 0.1 : 0) +
    (isBig ? 0.1 : 0);
  return {
    value: {
      x: roundTo(track.block.centerX, 3),
      y: roundTo(track.block.centerY, 3),
      size: roundTo(look.size, 4),
      uppercase: look.uppercase,
      bold: look.bold,
      textColor: toHex(look.textColour),
      plateColor: look.plate ? toHex(look.plate.colour) : null,
      durationMs: stay.durationMs,
      opening,
    },
    confidence: roundTo(sure * (0.7 + 0.3 * look.confidence), 2),
    moments: momentsAt(frames, stay.times),
  };
};

/** The surest ones, in the order they show. */
export const measureTitles = (
  candidates: readonly TitleCandidate[],
  frames: readonly FrameSample[]
): Measured<TitleFinding>[] =>
  candidates
    .flatMap((candidate) => {
      const title = measureTitle(candidate, frames);
      return title ? [title] : [];
    })
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, MOST_TITLES)
    .sort((a, b) => a.moments[0].atMs - b.moments[0].atMs);
