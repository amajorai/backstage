// Stored reference videos inside their limits: a reference without an id or a
// file is dropped, a damaged finding reads as "not found". Pure.

import {
  isPlainObject,
  type PlainObject,
  readBoolean,
  readHexColor,
  readNumber,
  readObject,
  readOneOf,
  readString,
} from "@/lib/presets/sanitize-fields";
import type {
  CaptionFinding,
  ColourFinding,
  LayoutFinding,
  Measured,
  Moment,
  PaceNumbers,
  ReferenceCollection,
  ReferenceMeasurement,
  ReferenceStatus,
  SoundFinding,
  TitleFinding,
  VideoReference,
} from "@/studio/references/types";

const MAX_MOMENTS = 12;
const MAX_TITLES = 50;
const MAX_PALETTE = 5;
const MAX_TITLE_LENGTH = 200;

/** What Rust takes as the name of a reference's folder. */
const REFERENCE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const FRAME_NAME = /^[A-Za-z0-9_-]{1,64}\.jpg$/;

const ASPECTS: readonly LayoutFinding["aspect"][] = [
  "16:9",
  "9:16",
  "1:1",
  "4:5",
  "4:3",
  "auto",
];

export const UNREADABLE_FINDINGS =
  "What was found in this video could not be read. Read it again.";

export const isReferenceId = (value: string): boolean =>
  REFERENCE_ID.test(value);

/** True for the plain file name of a still, never for a path. */
export const isFrameName = (value: string): boolean => FRAME_NAME.test(value);

const readFrameName = (value: unknown): string | undefined =>
  typeof value === "string" && isFrameName(value) ? value : undefined;

const positive = (value: unknown, fallback = 0): number =>
  readNumber(value, fallback, 0);

const fraction = (value: unknown, fallback = 0): number =>
  readNumber(value, fallback, 0, 1);

const numberOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const positiveOrNull = (value: unknown): number | null => {
  const number = numberOrNull(value);
  return number === null ? null : Math.max(0, number);
};

const colorOrNull = (value: unknown): string | null =>
  readHexColor(value, "") || null;

const readMoments = (value: unknown): Moment[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const moments: Moment[] = [];
  for (const entry of value.slice(0, MAX_MOMENTS)) {
    if (isPlainObject(entry)) {
      const frame = readFrameName(entry.frame);
      moments.push({
        atMs: positive(entry.atMs),
        ...(frame ? { frame } : {}),
      });
    }
  }
  return moments;
};

const readMeasured = <T>(
  value: unknown,
  readValue: (value: PlainObject) => T
): Measured<T> | null =>
  isPlainObject(value) && isPlainObject(value.value)
    ? {
        value: readValue(value.value),
        confidence: fraction(value.confidence),
        moments: readMoments(value.moments),
      }
    : null;

const readPace = (value: PlainObject): PaceNumbers => ({
  cutsPerMinute: positive(value.cutsPerMinute),
  averageShotMs: positive(value.averageShotMs),
  medianShotMs: positive(value.medianShotMs),
  longestShotMs: positive(value.longestShotMs),
  hookCuts: positive(value.hookCuts),
  longestSilenceMs: positiveOrNull(value.longestSilenceMs),
  silenceShare: positiveOrNull(value.silenceShare),
});

const readCaptions = (value: PlainObject): CaptionFinding => ({
  position: readOneOf(value.position, ["top", "middle", "bottom"], "bottom"),
  centerY: fraction(value.centerY, 0.8),
  size: fraction(value.size, 0.05),
  wordsPerLine: readNumber(value.wordsPerLine, 4, 1),
  reveal: readOneOf(value.reveal, ["line", "build", "word"], "line"),
  uppercase: readBoolean(value.uppercase, false),
  textColor: readHexColor(value.textColor, "#ffffff"),
  highlightColor: colorOrNull(value.highlightColor),
  highlightBox: readBoolean(value.highlightBox, false),
  strokeColor: colorOrNull(value.strokeColor),
  plateColor: colorOrNull(value.plateColor),
  plateOpacity: fraction(value.plateOpacity),
  bold: readBoolean(value.bold, false),
  coverage: fraction(value.coverage),
});

const readTitle = (value: PlainObject): TitleFinding => ({
  x: fraction(value.x, 0.5),
  y: fraction(value.y, 0.5),
  size: fraction(value.size, 0.08),
  uppercase: readBoolean(value.uppercase, false),
  bold: readBoolean(value.bold, false),
  textColor: readHexColor(value.textColor, "#ffffff"),
  plateColor: colorOrNull(value.plateColor),
  durationMs: positive(value.durationMs),
  opening: readBoolean(value.opening, false),
});

const readBackground = (value: unknown): LayoutFinding["background"] => {
  const data = readObject(value);
  if (data.type === "color") {
    return { type: "color", color: readHexColor(data.color, "#000000") };
  }
  if (data.type === "gradient") {
    return {
      type: "gradient",
      from: readHexColor(data.from, "#000000"),
      to: readHexColor(data.to, "#000000"),
      angle: readNumber(data.angle, 180, 0, 360),
    };
  }
  return { type: "none" };
};

const readLayout = (value: PlainObject): LayoutFinding => {
  const camera = isPlainObject(value.camera) ? value.camera : null;
  return {
    aspect: readOneOf(value.aspect, ASPECTS, "auto"),
    padding: fraction(value.padding),
    radius: fraction(value.radius),
    background: readBackground(value.background),
    camera: camera
      ? {
          shape: readOneOf(
            camera.shape,
            ["circle", "rounded", "square"],
            "circle"
          ),
          size: fraction(camera.size, 0.2),
          corner: readOneOf(
            camera.corner,
            ["top-left", "top-right", "bottom-left", "bottom-right"],
            "bottom-right"
          ),
        }
      : null,
  };
};

const readColour = (value: PlainObject): ColourFinding => ({
  brightness: fraction(value.brightness, 0.5),
  contrast: fraction(value.contrast, 0.5),
  saturation: fraction(value.saturation, 0.5),
  warmth: readNumber(value.warmth, 0, -1, 1),
  palette: (Array.isArray(value.palette) ? value.palette : [])
    .map((color) => readHexColor(color, ""))
    .filter(Boolean)
    .slice(0, MAX_PALETTE),
});

const readSound = (value: PlainObject): SoundFinding => ({
  loudness: numberOrNull(value.loudness),
  loudnessRange: numberOrNull(value.loudnessRange),
});

export const sanitizeMeasurement = (
  value: unknown
): ReferenceMeasurement | null => {
  if (!(isPlainObject(value) && typeof value.measureVersion === "number")) {
    return null;
  }
  const titles = Array.isArray(value.titles) ? value.titles : [];
  return {
    measureVersion: value.measureVersion,
    durationMs: positive(value.durationMs),
    width: positive(value.width),
    height: positive(value.height),
    pace: readMeasured(value.pace, readPace),
    captions: readMeasured(value.captions, readCaptions),
    titles: titles
      .slice(0, MAX_TITLES)
      .map((title) => readMeasured(title, readTitle))
      .filter((title): title is Measured<TitleFinding> => title !== null),
    layout: readMeasured(value.layout, readLayout),
    colour: readMeasured(value.colour, readColour),
    sound: readMeasured(value.sound, readSound),
  };
};

/** `reading` was cut off by closing the app, so it waits for its turn again. */
const readStatus = (value: unknown): ReferenceStatus => {
  const status = readOneOf<ReferenceStatus>(
    value,
    ["waiting", "reading", "ready", "failed"],
    "waiting"
  );
  return status === "reading" ? "waiting" : status;
};

const readReference = (value: unknown): VideoReference | null => {
  if (!isPlainObject(value)) {
    return null;
  }
  const id = readString(value.id, "");
  const path = readString(readObject(value.source).path, "");
  if (!(isReferenceId(id) && path)) {
    return null;
  }
  const measurement = sanitizeMeasurement(value.measurement) ?? undefined;
  const poster = readFrameName(value.poster);
  const durationMs = positive(value.durationMs);
  let status = readStatus(value.status);
  let problem = readString(value.problem, "");
  if (status === "ready" && !measurement) {
    status = "failed";
    problem = UNREADABLE_FINDINGS;
  }
  return {
    id,
    title: readString(value.title, "").slice(0, MAX_TITLE_LENGTH) || "Video",
    source: { type: "file", path },
    addedAt: readString(value.addedAt, new Date(0).toISOString()),
    status,
    ...(status === "failed" && problem ? { problem } : {}),
    ...(durationMs > 0 ? { durationMs } : {}),
    ...(poster ? { poster } : {}),
    ...(measurement ? { measurement } : {}),
  };
};

/** Null when the value is no collection at all. */
export const sanitizeReferenceCollection = (
  value: unknown
): ReferenceCollection | null => {
  if (!(isPlainObject(value) && Array.isArray(value.references))) {
    return null;
  }
  const seen = new Set<string>();
  const references: VideoReference[] = [];
  for (const entry of value.references) {
    const reference = readReference(entry);
    if (reference && !seen.has(reference.id)) {
      seen.add(reference.id);
      references.push(reference);
    }
  }
  return { references };
};
