// Turns Gemini's answer about a video into a `ReferenceMeasurement`, the
// same shape the computer's own measuring gives. The answer is a guess of a
// model, so it is checked strictly: a part with a missing, impossible or
// contradicting value is left out whole, never repaired, and even a sure
// answer counts less than something that was measured. Pure.

import { isPlainObject, type PlainObject } from "@/lib/presets/sanitize-fields";
import { MAX_WATCHED_MS } from "@/studio/references/links/watch-questions";
import { sanitizeMeasurement } from "@/studio/references/sanitize-reference";
import {
  type CaptionFinding,
  type ColourFinding,
  HOOK_MS,
  type LayoutFinding,
  type Measured,
  MIN_CONFIDENCE,
  type Moment,
  type PaceNumbers,
  type ReferenceMeasurement,
  type TitleFinding,
} from "@/studio/references/types";

/** Raised when the questions or this reading get better. */
export const WATCH_VERSION = 1;

const SECOND_MS = 1000;
const MINUTE_MS = 60_000;
const MAX_TITLES = 5;
const MAX_MOMENTS = 5;
/** So much may the length Gemini saw be off from the real one. */
const LENGTH_SLACK = 0.15;
const LENGTH_SLACK_MS = 3000;
/** Typical shot and number of cuts say the same thing within this factor. */
const PACE_SLACK = 3;
const PLATE_OPACITY = 0.8;
const ROUNDED = 0.03;

const TIME = /^(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)(?:\.\d+)?$/;
const HEX = /^#[0-9a-f]{6}$/i;

/** A measured finding is at 0.7 and more; these stay under it on purpose. */
const SURENESS = { sure: 0.6, likely: 0.5, unsure: 0.3 } as const;
/** Gemini sees a few pictures a second, so it misses fast cuts. */
const MAX_PACE_SURENESS = 0.5;

const LETTER_SIZE = { small: 0.035, medium: 0.05, large: 0.075, huge: 0.11 };
const CAPTION_Y = { top: 0.15, middle: 0.5, bottom: 0.82 };
const BORDER = { none: 0, thin: 0.03, medium: 0.06, thick: 0.1 };
const CAMERA_SIZE = { small: 0.16, medium: 0.22, large: 0.3 };
const PLACES = {
  "top-left": [0.25, 0.15],
  top: [0.5, 0.15],
  "top-right": [0.75, 0.15],
  left: [0.25, 0.5],
  centre: [0.5, 0.5],
  right: [0.75, 0.5],
  "bottom-left": [0.25, 0.82],
  bottom: [0.5, 0.82],
  "bottom-right": [0.75, 0.82],
} as const;
const SHAPES = {
  "16:9": { aspect: "16:9", width: 1920, height: 1080 },
  "9:16": { aspect: "9:16", width: 1080, height: 1920 },
  "1:1": { aspect: "1:1", width: 1080, height: 1080 },
  "4:5": { aspect: "4:5", width: 1080, height: 1350 },
  "4:3": { aspect: "4:3", width: 1440, height: 1080 },
  other: { aspect: "auto", width: 0, height: 0 },
} as const;
// The middle of what `findings.ts` calls dark, soft, pale, cool and so on.
const BRIGHTNESS = { dark: 0.25, normal: 0.5, bright: 0.75 };
const CONTRAST = { soft: 0.2, normal: 0.45, strong: 0.75 };
const SATURATION = { pale: 0.12, natural: 0.35, vivid: 0.65 };
const WARMTH = { cool: -0.3, neutral: 0, warm: 0.3 };

const CORNERS = [
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
] as const;

// Sentences for the user, when the answer as a whole is of no use.
const NOT_WATCHED =
  "Gemini could not see this video. Try again, or add the file.";
const WRONG_LENGTH =
  "Gemini's answer does not fit this video. Try again, or add the file.";
const NO_ANSWER =
  "Gemini's answer could not be read. Try again, or add the file.";
const NOTHING_CLEAR =
  "Gemini found nothing clear in this video. Add the file to measure it on this computer.";

/** One value is not what it should be, so its part is left out. */
class UnclearPartError extends Error {}

const unclear = (what: string): never => {
  throw new UnclearPartError(what);
};

/** The number or word a given word stands for. */
const word = <T extends object>(
  data: PlainObject,
  key: string,
  meanings: T
): T[keyof T] => {
  const value = data[key];
  return typeof value === "string" && Object.hasOwn(meanings, value)
    ? meanings[value as keyof T]
    : unclear(key);
};

/** One of the words that are kept as they are. */
const choice = <T extends string>(
  data: PlainObject,
  key: string,
  allowed: readonly T[]
): T => allowed.find((value) => value === data[key]) ?? unclear(key);

const number = (
  data: PlainObject,
  key: string,
  least: number,
  most: number
): number => {
  const value = data[key];
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= least &&
    value <= most
    ? value
    : unclear(key);
};

const whole = (
  data: PlainObject,
  key: string,
  least: number,
  most: number
): number => {
  const value = number(data, key, least, most);
  return Number.isInteger(value) ? value : unclear(key);
};

const flag = (data: PlainObject, key: string): boolean => {
  const value = data[key];
  return typeof value === "boolean" ? value : unclear(key);
};

const hex = (value: unknown, key: string): string =>
  typeof value === "string" && HEX.test(value)
    ? value.toLowerCase()
    : unclear(key);

const colour = (data: PlainObject, key: string): string => hex(data[key], key);

const colourOrNull = (data: PlainObject, key: string): string | null =>
  data[key] === null ? null : hex(data[key], key);

const timeMs = (value: unknown): number | null => {
  const match = typeof value === "string" ? TIME.exec(value.trim()) : null;
  if (!match) {
    return null;
  }
  const [, hours = "0", minutes = "0", seconds = "0"] = match;
  return (
    (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) * SECOND_MS
  );
};

/**
 * The places a part was seen at. Naming only places the video does not have
 * means the part was made up.
 */
const momentsOf = (data: PlainObject, lengthMs: number): Moment[] => {
  const named = Array.isArray(data.examples) ? data.examples : [];
  const moments = named
    .map(timeMs)
    .filter((atMs): atMs is number => atMs !== null && atMs <= lengthMs)
    .slice(0, MAX_MOMENTS)
    .map((atMs) => ({ atMs }));
  return named.length > 0 && moments.length === 0
    ? unclear("examples")
    : moments;
};

/** Reads one part, or null when it is missing or does not hold together. */
const part = <T>(
  value: unknown,
  read: (data: PlainObject) => Measured<T> | null
): Measured<T> | null => {
  if (!isPlainObject(value)) {
    return null;
  }
  try {
    return read(value);
  } catch (error) {
    if (error instanceof UnclearPartError) {
      return null;
    }
    throw error;
  }
};

const readPace =
  (lengthMs: number) =>
  (data: PlainObject): Measured<PaceNumbers> => {
    const cuts = whole(data, "count", 0, lengthMs / 100);
    const hookCuts = whole(data, "inFirstFiveSeconds", 0, cuts);
    const typicalMs =
      number(data, "typicalShotSeconds", 0, lengthMs / SECOND_MS + 1) *
      SECOND_MS;
    const longestMs =
      number(data, "longestShotSeconds", 0, lengthMs / SECOND_MS + 1) *
      SECOND_MS;
    const averageMs = lengthMs / (cuts + 1);
    const factor = typicalMs / averageMs;
    if (
      factor > PACE_SLACK ||
      factor < 1 / PACE_SLACK ||
      // The longest shot is no shorter than the others, give or take.
      longestMs < Math.max(typicalMs, averageMs / PACE_SLACK)
    ) {
      return unclear("cuts");
    }
    return {
      value: {
        cutsPerMinute: Math.round((cuts * MINUTE_MS * 10) / lengthMs) / 10,
        averageShotMs: Math.round(averageMs),
        medianShotMs: Math.round(typicalMs),
        longestShotMs: Math.round(longestMs),
        hookCuts,
        // Not asked: a model cannot time a pause.
        longestSilenceMs: null,
        silenceShare: null,
      },
      confidence: Math.min(MAX_PACE_SURENESS, word(data, "sure", SURENESS)),
      moments: momentsOf(data, lengthMs),
    };
  };

const readCaptions =
  (lengthMs: number) =>
  (data: PlainObject): Measured<CaptionFinding> | null => {
    if (!flag(data, "shown")) {
      return null;
    }
    const plateColor = colourOrNull(data, "boxColor");
    const highlightColor = colourOrNull(data, "spokenWordColor");
    return {
      value: {
        position: choice(data, "position", ["top", "middle", "bottom"]),
        centerY: word(data, "position", CAPTION_Y),
        size: word(data, "size", LETTER_SIZE),
        wordsPerLine: whole(data, "wordsPerLine", 1, 20),
        reveal: choice(data, "reveal", ["line", "build", "word"]),
        uppercase: flag(data, "uppercase"),
        textColor: colour(data, "textColor"),
        highlightColor,
        highlightBox: highlightColor !== null && flag(data, "spokenWordOnBox"),
        strokeColor: colourOrNull(data, "outlineColor"),
        plateColor,
        plateOpacity: plateColor ? PLATE_OPACITY : 0,
        bold: flag(data, "bold"),
        coverage: number(data, "percentOfVideo", 1, 100) / 100,
      },
      confidence: word(data, "sure", SURENESS),
      moments: momentsOf(data, lengthMs),
    };
  };

const readTitle =
  (lengthMs: number) =>
  (data: PlainObject): Measured<TitleFinding> => {
    const startMs = timeMs(data.start) ?? unclear("start");
    const endMs = timeMs(data.end) ?? unclear("end");
    if (
      endMs < startMs ||
      startMs >= lengthMs ||
      endMs > lengthMs + SECOND_MS
    ) {
      return unclear("times");
    }
    const [x, y] = word(data, "place", PLACES);
    return {
      value: {
        x,
        y,
        size: word(data, "size", LETTER_SIZE),
        uppercase: flag(data, "uppercase"),
        bold: flag(data, "bold"),
        textColor: colour(data, "textColor"),
        plateColor: colourOrNull(data, "boxColor"),
        // Times are whole seconds: one that starts and ends in the same
        // second still showed for about one.
        durationMs: Math.max(SECOND_MS, endMs - startMs),
        opening: startMs < HOOK_MS,
      },
      confidence: word(data, "sure", SURENESS),
      moments: [{ atMs: startMs }],
    };
  };

const readBackground = (data: PlainObject): LayoutFinding["background"] => {
  const colours = Array.isArray(data.borderColors) ? data.borderColors : [];
  switch (choice(data, "borderFill", ["none", "one-colour", "gradient"])) {
    case "one-colour":
      return { type: "color", color: hex(colours[0], "borderColors") };
    case "gradient":
      return {
        type: "gradient",
        from: hex(colours[0], "borderColors"),
        to: hex(colours[1], "borderColors"),
        angle: 180,
      };
    default:
      return { type: "none" };
  }
};

const readLayout =
  (lengthMs: number) =>
  (data: PlainObject): Measured<LayoutFinding> => {
    const padding = word(data, "border", BORDER);
    const shape = choice(data, "camera", [
      "none",
      "circle",
      "rounded",
      "square",
    ]);
    return {
      value: {
        aspect: word(data, "shape", SHAPES).aspect,
        padding,
        radius: padding > 0 && flag(data, "roundedCorners") ? ROUNDED : 0,
        background: padding > 0 ? readBackground(data) : { type: "none" },
        camera:
          shape === "none"
            ? null
            : {
                shape,
                size: word(data, "cameraSize", CAMERA_SIZE),
                corner: choice(data, "cameraCorner", CORNERS),
              },
      },
      confidence: word(data, "sure", SURENESS),
      moments: momentsOf(data, lengthMs),
    };
  };

const readColours =
  (lengthMs: number) =>
  (data: PlainObject): Measured<ColourFinding> => {
    const palette = Array.isArray(data.palette)
      ? data.palette
      : unclear("palette");
    return {
      value: {
        brightness: word(data, "brightness", BRIGHTNESS),
        contrast: word(data, "contrast", CONTRAST),
        saturation: word(data, "saturation", SATURATION),
        warmth: word(data, "warmth", WARMTH),
        palette: [
          ...new Set(palette.slice(0, 5).map((value) => hex(value, "palette"))),
        ],
      },
      confidence: word(data, "sure", SURENESS),
      moments: momentsOf(data, lengthMs),
    };
  };

/** The length of the part that was watched; throws when it is not this video's. */
const watchedLength = (
  answer: PlainObject,
  knownMs: number | undefined
): number => {
  const seenMs = timeMs(answer.videoLength);
  if (!seenMs) {
    throw new Error(NO_ANSWER);
  }
  if (knownMs === undefined) {
    return seenMs;
  }
  const expectedMs = Math.min(knownMs, MAX_WATCHED_MS);
  const slack = Math.max(LENGTH_SLACK_MS, expectedMs * LENGTH_SLACK);
  if (Math.abs(seenMs - expectedMs) > slack) {
    throw new Error(WRONG_LENGTH);
  }
  return expectedMs;
};

const isClear = (finding: Measured<unknown> | null): boolean =>
  finding !== null && finding.confidence >= MIN_CONFIDENCE;

/**
 * The findings in Gemini's answer. `knownMs` is the length YouTube gave, if
 * any. Throws an error with a sentence for the user when nothing is usable.
 */
export const readWatchAnswer = (
  answer: unknown,
  knownMs: number | undefined
): ReferenceMeasurement => {
  if (!isPlainObject(answer)) {
    throw new Error(NO_ANSWER);
  }
  if (answer.watched !== true) {
    throw new Error(NOT_WATCHED);
  }
  const lengthMs = watchedLength(answer, knownMs);
  const titles = Array.isArray(answer.titles) ? answer.titles : [];
  const layoutShape = isPlainObject(answer.layout) ? answer.layout.shape : null;
  const shape =
    typeof layoutShape === "string" && Object.hasOwn(SHAPES, layoutShape)
      ? SHAPES[layoutShape as keyof typeof SHAPES]
      : SHAPES.other;
  const measurement = sanitizeMeasurement({
    measureVersion: WATCH_VERSION,
    durationMs: lengthMs,
    // Only the shape is known; the size stands for it.
    width: shape.width,
    height: shape.height,
    pace: part(answer.cuts, readPace(lengthMs)),
    captions: part(answer.captions, readCaptions(lengthMs)),
    titles: titles
      .slice(0, MAX_TITLES)
      .map((title) => part(title, readTitle(lengthMs)))
      .filter((title) => title !== null),
    layout: part(answer.layout, readLayout(lengthMs)),
    colour: part(answer.colours, readColours(lengthMs)),
    sound: null,
  });
  if (!measurement) {
    throw new Error(NO_ANSWER);
  }
  const { pace, captions, layout, colour: colours } = measurement;
  const found = [pace, captions, layout, colours, ...measurement.titles];
  if (!found.some(isClear)) {
    throw new Error(NOTHING_CLEAR);
  }
  return measurement;
};
