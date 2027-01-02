// The thumbnail part of a style, from the thumbnails of a collection: the
// middle of their light, words and subject, and the palette most like all
// the others. Pure.

import { countLabel } from "@/lib/count-label";
import {
  hexDistance,
  middleColor,
  pickField,
  vote,
  type Weighted,
  type WeightedList,
  weightedMedian,
} from "@/studio/presets/edit-style/summary";
import type {
  StylePart,
  ThumbnailRule,
} from "@/studio/presets/edit-style/types";
import { placeWords } from "@/studio/references/thumbnail-words";
import {
  MIN_CONFIDENCE,
  type ThumbnailFinding,
  type ThumbnailSubject,
  type ThumbnailText,
  type VideoReference,
} from "@/studio/references/types";

/** Further than any two colours are apart. */
const NO_COLOUR = 500;

interface SeenThumbnail extends Weighted<ThumbnailFinding> {
  reference: VideoReference;
}

const asList = <T>(items: T[]): [T, ...T[]] | null => {
  const [first, ...rest] = items;
  return first ? [first, ...rest] : null;
};

/** The entries that have the field, when at least half of them do. */
const present = <T>(
  items: readonly Weighted<T | null>[]
): WeightedList<T> | null => {
  const there = items.flatMap(({ value, weight }) =>
    value === null ? [] : [{ value, weight }]
  );
  const [first, ...rest] = there;
  return first && there.length * 2 >= items.length ? [first, ...rest] : null;
};

/** How far the colours of `a` are from the nearest ones of `b`. */
const apart = (a: readonly string[], b: readonly string[]): number =>
  a.reduce(
    (sum, colour) =>
      sum +
      Math.min(NO_COLOUR, ...b.map((other) => hexDistance(colour, other))),
    0
  ) / Math.max(1, a.length);

/** Colours belong together: one whole palette is taken, never a mix. */
const usualPalette = (palettes: WeightedList<string[]>): string[] => {
  let best = palettes[0].value;
  let bestCost = Number.POSITIVE_INFINITY;
  for (const { value } of palettes) {
    if (value.length === 0) {
      continue;
    }
    const cost = palettes.reduce(
      (sum, other) => sum + apart(other.value, value) * other.weight,
      0
    );
    if (cost < bestCost) {
      best = value;
      bestCost = cost;
    }
  }
  return best;
};

const colourOf = (seen: WeightedList<ThumbnailFinding>) => {
  const middle = (read: (value: ThumbnailFinding["colour"]) => number) =>
    weightedMedian(pickField(seen, ({ colour }) => read(colour)));
  return {
    brightness: middle(({ brightness }) => brightness),
    contrast: middle(({ contrast }) => contrast),
    saturation: middle(({ saturation }) => saturation),
    warmth: middle(({ warmth }) => warmth),
    palette: usualPalette(pickField(seen, ({ colour }) => colour.palette)),
  };
};

/** Null when most of the texts are drawn without this colour. */
const extraColour = (
  texts: WeightedList<ThumbnailText>,
  read: (text: ThumbnailText) => string | null
): string | null => {
  const colours = present(pickField(texts, read));
  return colours ? middleColor(colours, colours[0].value) : null;
};

const textOf = (texts: WeightedList<ThumbnailText>): ThumbnailRule["text"] => {
  const middle = (read: (text: ThumbnailText) => number) =>
    weightedMedian(pickField(texts, read));
  return {
    words: middle(({ words }) => words),
    x: middle(({ x }) => x),
    y: middle(({ y }) => y),
    size: middle(({ size }) => size),
    textColor: middleColor(
      pickField(texts, ({ textColor }) => textColor),
      "#ffffff"
    ),
    strokeColor: extraColour(texts, ({ strokeColor }) => strokeColor),
    plateColor: extraColour(texts, ({ plateColor }) => plateColor),
    uppercase: vote(pickField(texts, ({ uppercase }) => uppercase)),
    bold: vote(pickField(texts, ({ bold }) => bold)),
  };
};

const subjectOf = (
  subjects: WeightedList<ThumbnailSubject>
): ThumbnailSubject => {
  const middle = (read: (subject: ThumbnailSubject) => number) =>
    weightedMedian(pickField(subjects, read));
  return {
    x: middle(({ x }) => x),
    y: middle(({ y }) => y),
    width: middle(({ width }) => width),
    height: middle(({ height }) => height),
  };
};

const sayThumbnail = ({ text }: ThumbnailFinding): string =>
  text ? `${countLabel(text.words, "word")} ${placeWords(text)}` : "No words";

/** Null when no thumbnail was measured well enough. */
export const buildThumbnail = (
  references: readonly VideoReference[]
): StylePart<ThumbnailRule> | null => {
  const seen = asList<SeenThumbnail>(
    references.flatMap((reference) => {
      const found = reference.thumbnail?.found;
      return found && found.confidence >= MIN_CONFIDENCE
        ? [{ value: found.value, weight: found.confidence, reference }]
        : [];
    })
  );
  if (!seen) {
    return null;
  }
  const texts = present(pickField(seen, ({ text }) => text));
  // A picture nobody looked at for a subject has no say about it.
  const subjects = present(
    seen.flatMap(({ value: { subject }, weight }) =>
      subject === undefined ? [] : [{ value: subject, weight }]
    )
  );
  return {
    on: true,
    value: {
      colour: colourOf(seen),
      text: texts && textOf(texts),
      subject: subjects && subjectOf(subjects),
    },
    evidence: seen.map(({ value, reference }) => ({
      text: `${sayThumbnail(value)} in the thumbnail of ${reference.title}`,
      referenceId: reference.id,
      atMs: 0,
    })),
  };
};
