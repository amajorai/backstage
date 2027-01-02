// The titles part of a style. A video that opens with a title shows its main
// design there, so those titles decide the look when most videos have one.
// Pure.

import { BUILT_IN_TITLES } from "@/studio/presets/built-in-titles";
import {
  middleColor,
  pickField,
  vote,
  type Weighted,
  weightedMedian,
} from "@/studio/presets/edit-style/summary";
import type {
  StyleEvidence,
  StylePart,
  TitleRule,
} from "@/studio/presets/edit-style/types";
import type { TitleStyle } from "@/studio/presets/title-style";
import type { TitleFinding } from "@/studio/references/types";
import type { TextAlign } from "@/studio/types";

export interface SeenTitle extends Weighted<TitleFinding> {
  evidence: StyleEvidence;
}

type SeenTitles = [SeenTitle, ...SeenTitle[]];

/** Titles with their centre in the outer parts hang on that side. */
const LEFT_BELOW = 0.38;
const RIGHT_ABOVE = 0.62;
const SIDE_MARGIN = 0.06;
const BOLD_WEIGHT = 800;
const NORMAL_WEIGHT = 600;
const PLATE = { opacity: 0.88, padding: 0.45, radius: 0.18 } as const;

const sideOf = (x: number): TextAlign => {
  if (x < LEFT_BELOW) {
    return "left";
  }
  return x > RIGHT_ABOVE ? "right" : "center";
};

const anchorOf: Record<TextAlign, number> = {
  left: SIDE_MARGIN,
  center: 0.5,
  right: 1 - SIDE_MARGIN,
};

const lookOf = (titles: SeenTitles): TitleStyle => {
  const align = vote(pickField(titles, ({ x }) => sideOf(x)));
  const base = BUILT_IN_TITLES[align === "center" ? 0 : 1].look;
  const color = middleColor(
    pickField(titles, ({ textColor }) => textColor),
    base.style.color
  );
  const plates = pickField(titles, ({ plateColor }) => plateColor);
  const hasPlate = vote(
    pickField(titles, ({ plateColor }) => plateColor !== null)
  );
  const bold = vote(pickField(titles, (title) => title.bold));
  return {
    ...base,
    sample: "Title",
    style: {
      ...base.style,
      fontFamily: bold ? "Montserrat" : "Inter",
      fontWeight: bold ? BOLD_WEIGHT : NORMAL_WEIGHT,
      fontSize: weightedMedian(pickField(titles, ({ size }) => size)),
      color,
      align,
      background: hasPlate
        ? {
            color: middleColor(
              plates.filter(
                (plate): plate is Weighted<string> => plate.value !== null
              ),
              "#000000"
            ),
            ...PLATE,
          }
        : null,
      shadow: !hasPlate,
      subline: base.style.subline ? { ...base.style.subline, color } : null,
      accentColor: null,
    },
    x: anchorOf[align],
    y: weightedMedian(pickField(titles, ({ y }) => y)),
  };
};

const asList = (titles: SeenTitle[]): SeenTitles | null => {
  const [first, ...rest] = titles;
  return first ? [first, ...rest] : null;
};

const videosWith = (titles: readonly SeenTitle[]): number =>
  new Set(titles.map(({ evidence }) => evidence.referenceId)).size;

/** Null when fewer than half of the videos have a title. */
export const buildTitles = (
  titles: SeenTitle[],
  videoCount: number,
  defaultMs: number
): StylePart<TitleRule> | null => {
  const openings = asList(titles.filter(({ value }) => value.opening));
  const opens = openings !== null && videosWith(openings) * 2 >= videoCount;
  const deciding = opens ? openings : asList(titles);
  if (!deciding || videosWith(titles) * 2 < videoCount) {
    return null;
  }
  return {
    on: true,
    value: {
      look: lookOf(deciding),
      openingTitle: opens,
      openingTitleMs: opens
        ? weightedMedian(pickField(deciding, ({ durationMs }) => durationMs))
        : defaultMs,
      uppercase: vote(pickField(deciding, ({ uppercase }) => uppercase)),
    },
    evidence: deciding.map(({ evidence }) => evidence),
  };
};
