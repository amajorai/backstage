// What was measured in one video, in words a person reads: one row for each
// thing that was found, with how sure it is and where it was seen. Pure.

import { countLabel } from "@/lib/count-label";
import { formatPercent } from "@/studio/lib/format";
import {
  type CaptionFinding,
  type ColourFinding,
  type LayoutFinding,
  type Measured,
  MIN_CONFIDENCE,
  type Moment,
  type PaceNumbers,
  type ReferenceMeasurement,
  type SoundFinding,
  type TitleFinding,
  type ZoomFinding,
} from "@/studio/references/types";

/** "cuts, captions and titles". */
export const joinWords = (words: readonly string[]): string =>
  new Intl.ListFormat("en-GB", { type: "conjunction" }).format(words);

export interface FindingRow {
  key: string;
  title: string;
  /** Plain words, one line each. */
  lines: string[];
  /** Colours to show next to the words, `#rrggbb`. */
  colours: string[];
  sureness: string;
  moments: Moment[];
}

const MS_PER_SECOND = 1000;
const SURE = 0.75;
/** Further apart than this from the middle reads as darker, warmer and so on. */
const DARK = 0.35;
const BRIGHT = 0.65;
const SOFT = 0.3;
const STRONG = 0.6;
const PALE = 0.2;
const VIVID = 0.5;
const TINTED = 0.15;
const MAX_MOMENTS = 6;

const tidy = (value: number): string => String(Math.round(value * 10) / 10);

const seconds = (ms: number): string => `${tidy(ms / MS_PER_SECOND)} s`;

export const surenessOf = (confidence: number): string => {
  if (confidence >= SURE) {
    return "Sure";
  }
  return confidence >= MIN_CONFIDENCE
    ? "Fairly sure"
    : "Not sure, left out of styles";
};

/** One moment for each place and still, in the order of the video. */
const placesOf = (moments: readonly Moment[]): Moment[] => {
  const seen = new Set<string>();
  const places: Moment[] = [];
  for (const moment of [...moments].sort((a, b) => a.atMs - b.atMs)) {
    const key = moment.frame ?? String(moment.atMs);
    if (!seen.has(key)) {
      seen.add(key);
      places.push(moment);
    }
  }
  return places.slice(0, MAX_MOMENTS);
};

const paceLines = (pace: PaceNumbers): string[] => {
  const lines = [
    `${tidy(pace.cutsPerMinute)} cuts a minute, a shot lasts ${seconds(pace.averageShotMs)} on average`,
    `${countLabel(pace.hookCuts, "cut")} in the first 5 seconds`,
  ];
  if (pace.longestSilenceMs !== null) {
    lines.push(`Longest pause in speech: ${seconds(pace.longestSilenceMs)}`);
  }
  return lines;
};

const PLACE_WORDS: Record<CaptionFinding["position"], string> = {
  bottom: "At the bottom",
  middle: "In the middle",
  top: "At the top",
};

const REVEAL_WORDS: Record<CaptionFinding["reveal"], string> = {
  line: "a whole line at once",
  build: "word by word",
  word: "one word at a time",
};

/** "bold capitals". */
export const letterWords = (finding: {
  bold: boolean;
  uppercase: boolean;
}): string =>
  [
    finding.bold ? "bold" : "regular",
    finding.uppercase ? "capitals" : "letters",
  ].join(" ");

const captionLines = (captions: CaptionFinding): string[] => {
  const lines = [
    `${PLACE_WORDS[captions.position]}, ${REVEAL_WORDS[captions.reveal]}`,
    `About ${countLabel(Math.max(1, Math.round(captions.wordsPerLine)), "word")} in a line, ${letterWords(captions)}, size ${formatPercent(captions.size)}`,
  ];
  if (captions.highlightColor) {
    lines.push(
      captions.highlightBox
        ? "The spoken word is on a coloured box"
        : "The spoken word has its own colour"
    );
  }
  lines.push(`On screen for ${formatPercent(captions.coverage)} of the video`);
  return lines;
};

const captionColours = (captions: CaptionFinding): string[] => [
  ...new Set(
    [
      captions.textColor,
      captions.highlightColor,
      captions.strokeColor,
      captions.plateColor,
    ].filter((colour) => colour !== null)
  ),
];

const titleLine = (title: TitleFinding): string =>
  [
    title.opening ? "At the start" : "Later in the video",
    `for ${seconds(title.durationMs)}`,
    letterWords(title),
    title.plateColor ? "on a coloured box" : null,
  ]
    .filter((part) => part !== null)
    .join(", ");

const titleRow = (
  titles: readonly Measured<TitleFinding>[]
): FindingRow | null => {
  if (titles.length === 0) {
    return null;
  }
  const surest = Math.max(...titles.map((title) => title.confidence));
  return {
    key: "titles",
    title: titles.length === 1 ? "1 title" : `${titles.length} titles`,
    lines: [...new Set(titles.map((title) => titleLine(title.value)))],
    colours: [
      ...new Set(
        titles
          .flatMap(({ value }) => [value.textColor, value.plateColor])
          .filter((colour) => colour !== null)
      ),
    ],
    sureness: surenessOf(surest),
    moments: placesOf(titles.flatMap((title) => title.moments)),
  };
};

const BACKGROUND_WORDS: Record<LayoutFinding["background"]["type"], string> = {
  none: "a plain border",
  color: "a border in one colour",
  gradient: "a border with a gradient",
};

const layoutLines = (layout: LayoutFinding): string[] => {
  const shape =
    layout.aspect === "auto" ? "Its own shape" : `Shape ${layout.aspect}`;
  const border =
    layout.padding > 0
      ? `${BACKGROUND_WORDS[layout.background.type]} (${formatPercent(layout.padding)})`
      : "no border";
  const { camera } = layout;
  return [
    `${shape}, ${border}`,
    camera
      ? `A ${camera.shape} camera picture at the ${camera.corner.replace("-", " ")}, size ${formatPercent(camera.size)}`
      : "No camera picture over the video",
  ];
};

const layoutColours = ({ background }: LayoutFinding): string[] => {
  if (background.type === "color") {
    return [background.color];
  }
  return background.type === "gradient" ? [background.from, background.to] : [];
};

/** The low, middle or high word for a number. */
const grade = (
  value: number,
  low: number,
  high: number,
  words: readonly [string, string, string]
): string => {
  if (value < low) {
    return words[0];
  }
  return value > high ? words[2] : words[1];
};

/** "Dark, strong contrast, vivid colours, warm". */
export const colourLine = (colour: ColourFinding): string =>
  [
    grade(colour.brightness, DARK, BRIGHT, ["Dark", "Medium light", "Bright"]),
    grade(colour.contrast, SOFT, STRONG, [
      "soft contrast",
      "normal contrast",
      "strong contrast",
    ]),
    grade(colour.saturation, PALE, VIVID, [
      "pale colours",
      "natural colours",
      "vivid colours",
    ]),
    grade(colour.warmth, -TINTED, TINTED, ["cool", "neutral", "warm"]),
  ].join(", ");

const soundLines = (sound: SoundFinding): string[] => [
  ...(sound.loudness === null ? [] : [`Loudness ${tidy(sound.loudness)} LUFS`]),
  ...(sound.loudnessRange === null
    ? []
    : [`Range ${tidy(sound.loudnessRange)} LU between quiet and loud`]),
];

const zoomLines = (zooms: ZoomFinding): string[] => [
  `About ${tidy(zooms.zoomsPerMinute)} zooms a minute, ${zooms.kind === "slow" ? "slow pushes" : "quick punches"}`,
  `${formatPercent(zooms.strength - 1)} closer in ${seconds(zooms.durationMs)}`,
];

const row = <T>(
  key: string,
  title: string,
  measured: Measured<T> | null,
  words: (value: T) => { lines: string[]; colours?: string[] }
): FindingRow | null => {
  if (!measured) {
    return null;
  }
  const { lines, colours = [] } = words(measured.value);
  return lines.length === 0
    ? null
    : {
        key,
        title,
        lines,
        colours,
        sureness: surenessOf(measured.confidence),
        moments: placesOf(measured.moments),
      };
};

const zoomRow = (
  zooms: Measured<ZoomFinding> | null
): [string, FindingRow | null] => [
  "zooms",
  row("zooms", "Zooms", zooms, (value) => ({ lines: zoomLines(value) })),
];

/** Every finding of a video, and the things that were looked for in vain. */
export const describeFindings = (
  measurement: ReferenceMeasurement
): { rows: FindingRow[]; missing: string[] } => {
  const found: [string, FindingRow | null][] = [
    [
      "pace",
      row("pace", "Pace", measurement.pace, (pace) => ({
        lines: paceLines(pace),
      })),
    ],
    [
      "captions",
      row("captions", "Captions", measurement.captions, (captions) => ({
        lines: captionLines(captions),
        colours: captionColours(captions),
      })),
    ],
    ["titles", titleRow(measurement.titles)],
    [
      "layout",
      row("layout", "Layout", measurement.layout, (layout) => ({
        lines: layoutLines(layout),
        colours: layoutColours(layout),
      })),
    ],
    [
      "colours",
      row("colour", "Colours", measurement.colour, (colour) => ({
        lines: [colourLine(colour)],
        colours: colour.palette,
      })),
    ],
    [
      "sound",
      row("sound", "Sound", measurement.sound, (sound) => ({
        lines: soundLines(sound),
      })),
    ],
    // A video read before zooms were looked for says nothing about them.
    ...(measurement.zooms === undefined ? [] : [zoomRow(measurement.zooms)]),
  ];
  return {
    rows: found.flatMap(([, finding]) => (finding ? [finding] : [])),
    missing: found.flatMap(([name, finding]) => (finding ? [] : [name])),
  };
};
