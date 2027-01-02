// Stored reference videos inside their limits: a reference without an id or
// without a file or link is dropped, a damaged finding reads as "not found".
// Pure.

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
import { cleanLink } from "@/studio/references/links/parse-links";
import { readColour, readSubject } from "@/studio/references/read-picture";
import type {
  CaptionFinding,
  LayoutFinding,
  Measured,
  Moment,
  PaceNumbers,
  ReferenceCollection,
  ReferenceMeasurement,
  ReferenceSource,
  ReferenceStatus,
  ReferenceThumbnail,
  SoundFinding,
  ThumbnailFinding,
  TitleFinding,
  VideoReference,
  ZoomFinding,
} from "@/studio/references/types";

const MAX_MOMENTS = 12;
const MAX_TITLES = 50;
const MAX_TITLE_LENGTH = 200;
const MAX_ZOOM_STRENGTH = 10;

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

const readSound = (value: PlainObject): SoundFinding => ({
  loudness: numberOrNull(value.loudness),
  loudnessRange: numberOrNull(value.loudnessRange),
});

const readZooms = (value: PlainObject): ZoomFinding => ({
  zoomsPerMinute: positive(value.zoomsPerMinute),
  kind: readOneOf(value.kind, ["quick", "slow"], "quick"),
  strength: readNumber(value.strength, 1, 1, MAX_ZOOM_STRENGTH),
  durationMs: positive(value.durationMs),
});

const readThumbnailText = (value: PlainObject): ThumbnailFinding["text"] => ({
  words: positive(value.words, 1),
  share: fraction(value.share),
  x: fraction(value.x, 0.5),
  y: fraction(value.y, 0.5),
  size: fraction(value.size, 0.15),
  textColor: readHexColor(value.textColor, "#ffffff"),
  strokeColor: colorOrNull(value.strokeColor),
  plateColor: colorOrNull(value.plateColor),
  uppercase: readBoolean(value.uppercase, false),
  bold: readBoolean(value.bold, false),
});

const readThumbnailFinding = (value: PlainObject): ThumbnailFinding => ({
  colour: readColour(readObject(value.colour)),
  text: isPlainObject(value.text) ? readThumbnailText(value.text) : null,
  // Missing says more than null: nobody looked for a subject yet.
  ...(value.subject === undefined
    ? {}
    : { subject: readSubject(value.subject) }),
});

const readThumbnail = (value: unknown): ReferenceThumbnail | null => {
  const thumbnail = readObject(value);
  const found = readMeasured(thumbnail.found, readThumbnailFinding);
  return found
    ? { from: readOneOf(thumbnail.from, ["link", "picture"], "picture"), found }
    : null;
};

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
    // Missing says more than null: nobody looked for zooms in this video yet.
    ...(value.zooms === undefined
      ? {}
      : { zooms: readMeasured(value.zooms, readZooms) }),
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

/** A link is checked again: only a web address that is really a video's. */
const readSource = (value: unknown): ReferenceSource | null => {
  const source = readObject(value);
  if (source.type === "link") {
    return cleanLink(readString(source.url, ""));
  }
  const path = readString(source.path, "");
  return path ? { type: "file", path } : null;
};

const readReference = (value: unknown): VideoReference | null => {
  if (!isPlainObject(value)) {
    return null;
  }
  const id = readString(value.id, "");
  const source = readSource(value.source);
  if (!(isReferenceId(id) && source)) {
    return null;
  }
  const measurement = sanitizeMeasurement(value.measurement) ?? undefined;
  const thumbnail = readThumbnail(value.thumbnail);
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
    source,
    addedAt: readString(value.addedAt, new Date(0).toISOString()),
    status,
    ...(status === "failed" && problem ? { problem } : {}),
    ...(durationMs > 0 ? { durationMs } : {}),
    ...(poster ? { poster } : {}),
    ...(measurement ? { measurement } : {}),
    ...(thumbnail ? { thumbnail } : {}),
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
