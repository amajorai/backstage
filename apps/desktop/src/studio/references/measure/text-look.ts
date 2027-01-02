// The look of captions or a title, agreed on by several lines of it: one
// still can have the picture's own colours behind the letters, many can't.
// Pure.

import {
  type LineLook,
  type PlateSample,
  readLine,
} from "@/studio/references/measure/line-look";
import {
  guessLetterColour,
  type LineScan,
  SAME_PAINT,
} from "@/studio/references/measure/line-scan";
import { deviation, mean, median } from "@/studio/references/measure/numbers";
import {
  agreedColour,
  colourDistance,
  lumaOf,
  type Rgb,
} from "@/studio/references/measure/pixels";

export interface TextLook {
  textColour: Rgb;
  /** Font size over the shorter side of the frame. */
  size: number;
  uppercase: boolean;
  bold: boolean;
  stroke: Rgb | null;
  plate: { colour: Rgb; opacity: number } | null;
  highlight: { colour: Rgb; box: boolean } | null;
  /** How much the lines agree, 0 to 1. */
  confidence: number;
}

/** From this stem on letters are heavy (weight 700 and up). */
const BOLD_STEM = 0.125;
const LEAST_OPACITY = 0.25;
const LETTERS = /\p{L}/gu;
const CAPITALS = /\p{Lu}/gu;

const findStroke = (looks: readonly LineLook[]): Rgb | null => {
  const clear = looks.flatMap(({ edge, edgeFar }) =>
    edge && edgeFar !== null && edge.share >= 0.5 && edgeFar < 0.35
      ? [{ colour: edge.colour, weight: 1 }]
      : []
  );
  const agreed = agreedColour(clear);
  if (!agreed) {
    return null;
  }
  const near = (colour: Rgb) => colourDistance(colour, agreed.colour) < 80;
  const yes = clear.filter((vote) => near(vote.colour)).length;
  // A dark outline on a dark picture can't be told; such a line has no vote.
  const no = looks.filter(
    ({ edge, edgeFar }) => edge && edgeFar !== null && !near(edge.colour)
  ).length;
  const enough = Math.min(2, looks.length);
  return yes >= enough && yes / (yes + no) >= 0.6 ? agreed.colour : null;
};

type Channel = 0 | 1 | 2;
const CHANNELS: readonly Channel[] = [0, 1, 2];

/**
 * A plate lets the picture through by `1 - opacity`: what is near follows
 * what is far with that slope. Null when the picture behind never changed
 * enough to see it.
 */
const slopeOfPlate = (samples: readonly PlateSample[]): number | null => {
  let both = 0;
  let spread = 0;
  for (const channel of CHANNELS) {
    const near = mean(samples.map((sample) => sample.near[channel]));
    const far = mean(samples.map((sample) => sample.far[channel]));
    for (const sample of samples) {
      both += (sample.near[channel] - near) * (sample.far[channel] - far);
      spread += (sample.far[channel] - far) ** 2;
    }
  }
  return samples.length >= 4 && spread / (samples.length * 3) >= 150
    ? Math.min(1, Math.max(0, both / spread))
    : null;
};

const plateColour = (samples: readonly PlateSample[], opacity: number): Rgb => {
  const part = (channel: Channel) => {
    const near = mean(samples.map((sample) => sample.near[channel]));
    const far = mean(samples.map((sample) => sample.far[channel]));
    return Math.min(255, Math.max(0, (near - (1 - opacity) * far) / opacity));
  };
  return [part(0), part(1), part(2)];
};

const findPlate = (samples: readonly PlateSample[]): TextLook["plate"] => {
  if (samples.length === 0) {
    return null;
  }
  const different = samples.filter(
    ({ near, far }) => colourDistance(near, far) > 20
  );
  // The picture itself changes from one height to the other, but not in the
  // same direction every time; a plate is one colour (or one shade) each time.
  if (different.length < samples.length * 0.5) {
    return null;
  }
  const textured = samples.filter((sample) => sample.farVaries >= 6);
  const variation = textured.map(
    ({ nearVaries, farVaries }) => nearVaries / farVaries
  );
  const calmer =
    textured.length >= Math.max(1, samples.length * 0.4)
      ? 1 - median(variation)
      : null;
  const slope = slopeOfPlate(samples);
  const nearSpread = deviation(
    samples.map(({ near }) => lumaOf(near[0], near[1], near[2]))
  );
  if (calmer === null && slope === null) {
    // One plain colour in front of another: a full plate, if always so.
    return different.length >= samples.length * 0.9 && nearSpread < 10
      ? { colour: plateColour(samples, 1), opacity: 1 }
      : null;
  }
  if (calmer !== null && calmer < LEAST_OPACITY) {
    return null;
  }
  if (slope !== null && slope > 1 - LEAST_OPACITY) {
    return null;
  }
  const guesses = [calmer, slope === null ? null : 1 - slope].filter(
    (guess) => guess !== null
  );
  const opacity = mean(guesses);
  const full = opacity > 0.92 ? 1 : opacity;
  return {
    colour: plateColour(samples, full),
    opacity: Math.round(full * 20) / 20,
  };
};

const findHighlight = (looks: readonly LineLook[]): TextLook["highlight"] => {
  // In a caption of two or three lines only one of them has the word.
  const several = looks.filter((look) => look.words > 1);
  const marks = several.flatMap((look) => (look.mark ? [look.mark] : []));
  if (marks.length < 3 || marks.length < several.length * 0.3) {
    return null;
  }
  const boxes = marks.filter((mark) => mark.box);
  const box = boxes.length >= marks.length / 2;
  const kind = marks.filter((mark) => mark.box === box);
  const agreed = agreedColour(
    kind.map((mark) => ({ colour: mark.colour, weight: 1 })),
    80
  );
  // Another colour each time is the picture showing through.
  return agreed &&
    agreed.share >= 0.6 &&
    agreed.share * kind.length >= several.length * 0.25
    ? { colour: agreed.colour, box }
    : null;
};

/** Whether the words are in capitals; one letter says nothing. */
export const isUppercase = (texts: readonly string[]): boolean => {
  const all = texts.join(" ");
  const letters = all.match(LETTERS)?.length ?? 0;
  const capitals = all.match(CAPITALS)?.length ?? 0;
  return letters >= 2 && capitals / letters >= 0.9;
};

/** Null when the letters could not be told from the picture. */
export const readLook = (
  scans: readonly LineScan[],
  texts: readonly string[]
): TextLook | null => {
  const guesses = scans.flatMap((scan) => {
    const guess = guessLetterColour(scan);
    return guess ? [{ colour: guess.colour, weight: 1 }] : [];
  });
  const agreed = agreedColour(guesses, SAME_PAINT);
  if (!agreed || guesses.length < scans.length * 0.3) {
    return null;
  }
  const textColour = agreed.colour;
  const looks = scans.flatMap((scan) => {
    const look = readLine(scan, textColour);
    return look ? [look] : [];
  });
  if (looks.length === 0) {
    return null;
  }
  const plate = findPlate(looks.flatMap((look) => look.plates));
  const stroke = findStroke(looks);
  // A plate close around the letters looks like an outline.
  const isPlateEdge =
    stroke && plate && colourDistance(stroke, plate.colour) < SAME_PAINT;
  const { short } = scans[0];
  const sizes = looks.map((look) => look.em / short);
  const size = median(sizes);
  const alike = sizes.filter((value) => Math.abs(value / size - 1) < 0.2);
  return {
    textColour,
    size,
    uppercase: isUppercase(texts),
    bold:
      median(looks.filter((look) => look.stem > 0).map((look) => look.stem)) >=
      BOLD_STEM,
    stroke: isPlateEdge ? null : stroke,
    plate,
    highlight: findHighlight(looks),
    confidence:
      agreed.share *
      (0.5 + 0.5 * (alike.length / looks.length)) *
      Math.min(1, 0.5 + looks.length / 6) *
      (looks.length >= scans.length * 0.5 ? 1 : 0.8),
  };
};
