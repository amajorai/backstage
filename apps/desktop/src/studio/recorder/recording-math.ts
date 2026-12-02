// Pure maths of a recording session: track offsets, the head trim of the
// countdown, the elapsed time shown in the recording bar, dropped frames,
// region rectangles and the MediaRecorder container choice. No React, no
// Tauri: everything here is covered by `__tests__/recording-math.test.ts`.

import type { CaptureDisplay, CaptureWindow } from "@/studio/lib/native";
import { MIN_CLIP_SOURCE_MS } from "@/studio/lib/timeline";

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

/**
 * Offset of a webview track (camera, microphone) against the screen track:
 * the wall clock time of its MediaRecorder `start` event minus the epoch time
 * of the first captured screen frame. Rounded to whole milliseconds.
 */
export const trackOffsetMs = (
  recorderStartEpochMs: number,
  sessionStartedAtEpochMs: number
): number => Math.round(recorderStartEpochMs - sessionStartedAtEpochMs);

/**
 * Source milliseconds at the head of the screen recording that belong to the
 * countdown (ffmpeg starts when the countdown starts, so encoders are warm when
 * it ends). The first clip starts here. Never negative, and always leaves at
 * least `MIN_CLIP_SOURCE_MS` of video; 0 when the recording is shorter.
 */
export const headTrimMs = (
  countdownEndEpochMs: number | null,
  sessionStartedAtEpochMs: number,
  durationMs: number
): number => {
  if (countdownEndEpochMs === null) {
    return 0;
  }
  const trim = Math.round(countdownEndEpochMs - sessionStartedAtEpochMs);
  if (!Number.isFinite(trim) || trim <= 0) {
    return 0;
  }
  if (durationMs - trim < MIN_CLIP_SOURCE_MS) {
    return 0;
  }
  return trim;
};

/**
 * Recorded time to show in the recording bar. The native status arrives about
 * twice a second, so while recording the time runs on from the last status
 * with the local clock. The countdown head is not counted.
 */
export const displayElapsedMs = (args: {
  elapsedMs: number;
  receivedAtMs: number;
  nowMs: number;
  running: boolean;
  headMs: number;
}): number => {
  const sinceStatus = args.running
    ? Math.max(0, Math.min(args.nowMs - args.receivedAtMs, 1500))
    : 0;
  return Math.max(0, args.elapsedMs + sinceStatus - args.headMs);
};

/** `m:ss` below an hour, `h:mm:ss` above. */
export const formatElapsed = (ms: number): string => {
  const totalSeconds = Math.floor(Math.max(0, ms) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const ss = seconds.toString().padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${ss}`;
  }
  return `${minutes}:${ss}`;
};

const pad2 = (value: number): string => value.toString().padStart(2, "0");

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/** `Recording 28 Nov 2026 19:55`, in local time. */
export const defaultRecordingName = (date: Date): string =>
  `Recording ${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

// ---------------------------------------------------------------------------
// Dropped frames
// ---------------------------------------------------------------------------

/** How long the warning stays after the last growth of the counter. */
export const DROPPED_WARNING_HOLD_MS = 8000;

export interface DroppedFramesState {
  /** Counter at the last status. */
  count: number;
  /** Local time the counter last grew, null when it never did. */
  lastIncreaseAtMs: number | null;
}

export const INITIAL_DROPPED_FRAMES: DroppedFramesState = {
  count: 0,
  lastIncreaseAtMs: null,
};

/** Folds a new `droppedFrames` value into the state. */
export const trackDroppedFrames = (
  previous: DroppedFramesState,
  droppedFrames: number,
  nowMs: number
): DroppedFramesState => {
  if (droppedFrames > previous.count) {
    return { count: droppedFrames, lastIncreaseAtMs: nowMs };
  }
  if (droppedFrames === previous.count) {
    return previous;
  }
  // A new session starts again from 0.
  return { count: droppedFrames, lastIncreaseAtMs: previous.lastIncreaseAtMs };
};

/** True while the warning should show: the counter grew in the last few seconds. */
export const isDroppingFrames = (
  state: DroppedFramesState,
  nowMs: number
): boolean =>
  state.lastIncreaseAtMs !== null &&
  nowMs - state.lastIncreaseAtMs < DROPPED_WARNING_HOLD_MS;

// ---------------------------------------------------------------------------
// Regions
// ---------------------------------------------------------------------------

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Smallest region side in physical pixels. */
export const MIN_REGION_SIDE = 64;

/** Largest even number not above `value` (H.264 needs even sizes). */
const floorEven = (value: number): number => Math.floor(value / 2) * 2;

/**
 * Keeps a region inside its display, at least `MIN_REGION_SIDE` on each side,
 * with whole pixel positions and even width and height (yuv420p and H.264
 * reject odd sizes).
 */
export const clampRegion = (
  rect: Rect,
  display: Pick<CaptureDisplay, "width" | "height">
): Rect => {
  const maxWidth = floorEven(display.width);
  const maxHeight = floorEven(display.height);
  const safe = (value: number, fallback: number): number =>
    Number.isFinite(value) ? value : fallback;
  const width = Math.min(
    maxWidth,
    Math.max(MIN_REGION_SIDE, floorEven(safe(rect.width, maxWidth)))
  );
  const height = Math.min(
    maxHeight,
    Math.max(MIN_REGION_SIDE, floorEven(safe(rect.height, maxHeight)))
  );
  const x = Math.min(
    Math.max(0, Math.round(safe(rect.x, 0))),
    display.width - width
  );
  const y = Math.min(
    Math.max(0, Math.round(safe(rect.y, 0))),
    display.height - height
  );
  return { x: Math.max(0, x), y: Math.max(0, y), width, height };
};

export type RegionPreset = "1080p" | "720p" | "square" | "full";

export const REGION_PRESETS: readonly { id: RegionPreset; label: string }[] = [
  { id: "1080p", label: "1920 x 1080" },
  { id: "720p", label: "1280 x 720" },
  { id: "square", label: "Square" },
  { id: "full", label: "Full display" },
];

/** A preset region, centred on the display and shrunk to fit it. */
export const presetRegion = (
  preset: RegionPreset,
  display: Pick<CaptureDisplay, "width" | "height">
): Rect => {
  const sizes: Record<RegionPreset, { width: number; height: number }> = {
    "1080p": { width: 1920, height: 1080 },
    "720p": { width: 1280, height: 720 },
    square: {
      width: Math.min(display.width, display.height),
      height: Math.min(display.width, display.height),
    },
    full: { width: display.width, height: display.height },
  };
  const wanted = sizes[preset];
  // Shrink while keeping the aspect ratio when the display is smaller.
  const fit = Math.min(
    1,
    display.width / wanted.width,
    display.height / wanted.height
  );
  const width = wanted.width * fit;
  const height = wanted.height * fit;
  return clampRegion(
    {
      x: (display.width - width) / 2,
      y: (display.height - height) / 2,
      width,
      height,
    },
    display
  );
};

// ---------------------------------------------------------------------------
// Display map
// ---------------------------------------------------------------------------

export interface DisplayLayout {
  /** Width divided by height of the box around all displays. */
  aspect: number;
  /** Each display as fractions (0 to 1) of that box, in input order. */
  items: {
    id: string;
    left: number;
    top: number;
    width: number;
    height: number;
  }[];
}

/**
 * Places displays by their real desktop positions inside one box, so the
 * picker draws them to scale and in the arrangement the OS uses.
 */
export const layoutDisplays = (
  displays: readonly Pick<
    CaptureDisplay,
    "id" | "x" | "y" | "width" | "height"
  >[]
): DisplayLayout => {
  if (displays.length === 0) {
    return { aspect: 16 / 9, items: [] };
  }
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const display of displays) {
    minX = Math.min(minX, display.x);
    minY = Math.min(minY, display.y);
    maxX = Math.max(maxX, display.x + display.width);
    maxY = Math.max(maxY, display.y + display.height);
  }
  const boxWidth = Math.max(1, maxX - minX);
  const boxHeight = Math.max(1, maxY - minY);
  return {
    aspect: boxWidth / boxHeight,
    items: displays.map((display) => ({
      id: display.id,
      left: (display.x - minX) / boxWidth,
      top: (display.y - minY) / boxHeight,
      width: display.width / boxWidth,
      height: display.height / boxHeight,
    })),
  };
};

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

const WHITESPACE = /\s+/;

/** Windows whose title or app name contain every word of the query. */
export const filterWindows = (
  windows: readonly CaptureWindow[],
  query: string
): CaptureWindow[] => {
  const words = query.toLowerCase().split(WHITESPACE).filter(Boolean);
  if (words.length === 0) {
    return [...windows];
  }
  return windows.filter((window) => {
    const haystack = `${window.title} ${window.appName}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
};

// ---------------------------------------------------------------------------
// Devices
// ---------------------------------------------------------------------------

/** Quietest level the meter shows, in dBFS. */
const METER_FLOOR_DB = -60;

/**
 * Meter level (0 to 1) of a block of audio samples: RMS in dBFS mapped
 * linearly from `METER_FLOOR_DB` (empty) to 0 dB (full), which matches how
 * loud speech looks on a meter far better than raw RMS.
 */
export const meterLevel = (samples: ArrayLike<number>): number => {
  if (samples.length === 0) {
    return 0;
  }
  let sum = 0;
  // biome-ignore lint/style/useForOf: ArrayLike is not iterable, and this runs every animation frame
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sum / samples.length);
  if (rms <= 0) {
    return 0;
  }
  const db = 20 * Math.log10(rms);
  return Math.min(1, Math.max(0, (db - METER_FLOOR_DB) / -METER_FLOOR_DB));
};

/** A sentence for a failed `getUserMedia`, from the DOMException name. */
export const deviceErrorMessage = (
  kind: "camera" | "microphone",
  error: unknown
): string => {
  const name =
    typeof error === "object" && error !== null && "name" in error
      ? String((error as { name: unknown }).name)
      : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return `Backstage is not allowed to use the ${kind}. Allow it in your system privacy settings, then pick it again.`;
    case "NotFoundError":
    case "OverconstrainedError":
      return `This ${kind} is not connected any more. Pick another one.`;
    case "NotReadableError":
    case "AbortError":
      return `The ${kind} is busy, probably in use by another app. Close that app and pick it again.`;
    default:
      return `The ${kind} could not be opened.`;
  }
};

// ---------------------------------------------------------------------------
// MediaRecorder container
// ---------------------------------------------------------------------------

export interface RecorderFormat {
  /** Empty string lets the browser choose. */
  mimeType: string;
  extension: "webm" | "mp4" | "ogg";
}

const VIDEO_CANDIDATES: readonly RecorderFormat[] = [
  { mimeType: "video/webm;codecs=vp9", extension: "webm" },
  { mimeType: "video/webm;codecs=vp8", extension: "webm" },
  { mimeType: "video/webm", extension: "webm" },
  // WebKit (macOS) records MP4 only.
  { mimeType: "video/mp4", extension: "mp4" },
];

const AUDIO_CANDIDATES: readonly RecorderFormat[] = [
  { mimeType: "audio/webm;codecs=opus", extension: "webm" },
  { mimeType: "audio/webm", extension: "webm" },
  { mimeType: "audio/ogg;codecs=opus", extension: "ogg" },
  { mimeType: "audio/mp4", extension: "mp4" },
];

/** The first container the webview can record, or the browser default. */
export const pickRecorderFormat = (
  kind: "camera" | "microphone",
  isTypeSupported: (mimeType: string) => boolean
): RecorderFormat => {
  const candidates = kind === "camera" ? VIDEO_CANDIDATES : AUDIO_CANDIDATES;
  for (const candidate of candidates) {
    if (isTypeSupported(candidate.mimeType)) {
      return candidate;
    }
  }
  return { mimeType: "", extension: "webm" };
};

/** File name of a raw webview track inside the project folder. */
export const webviewTrackFileName = (
  kind: "camera" | "microphone",
  format: RecorderFormat
): string => `${kind}-raw.${format.extension}`;
