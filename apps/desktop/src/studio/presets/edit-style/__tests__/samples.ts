// A minute of talking and the measurements of made-up videos, for the tests
// of this folder.

import type { StyleContext } from "@/studio/presets/edit-style/apply";
import type {
  CaptionFinding,
  LayoutFinding,
  Measured,
  PaceNumbers,
  ReferenceMeasurement,
  ThumbnailFinding,
  TitleFinding,
  VideoReference,
  ZoomFinding,
} from "@/studio/references/types";
import {
  createDefaultEdit,
  type RecordingProject,
  type TranscriptWord,
  type VideoEdit,
} from "@/studio/types";

export const LENGTH_MS = 60_000;
/** A sentence every 6 seconds: 4.5 seconds of words, then a pause. */
const SENTENCE_MS = 6000;
const PAUSE_FROM_MS = 4500;
const WORD_MS = 500;
const WORDS_PER_SENTENCE = 9;

export const talk = (): Pick<StyleContext, "silences" | "words"> => {
  const words: TranscriptWord[] = [];
  const silences: StyleContext["silences"] = [];
  for (let from = 0; from < LENGTH_MS; from += SENTENCE_MS) {
    for (let index = 0; index < WORDS_PER_SENTENCE; index++) {
      const start = from + index * WORD_MS;
      const last = index === WORDS_PER_SENTENCE - 1;
      words.push({
        text: last ? "end." : "word",
        start,
        end: start + WORD_MS - 50,
      });
    }
    silences.push({ start: from + PAUSE_FROM_MS, end: from + SENTENCE_MS });
  }
  return { words, silences };
};

export const projectOf = (
  name: string,
  edit: VideoEdit = createDefaultEdit(LENGTH_MS)
): RecordingProject => ({
  schemaVersion: 3,
  id: "project",
  name,
  createdAt: "2027-01-02T00:00:00Z",
  updatedAt: "2027-01-02T00:00:00Z",
  kind: "recording",
  sources: {
    display: {
      path: "display.mp4",
      width: 1920,
      height: 1080,
      fps: 30,
      durationMs: LENGTH_MS,
      offsetMs: 0,
    },
  },
  edit,
  transcripts: [],
});

export const contextOf = (
  name = "How we ship",
  sound = talk()
): StyleContext => {
  let count = 0;
  return {
    project: projectOf(name),
    ...sound,
    createId: () => {
      count += 1;
      return `new-${count}`;
    },
  };
};

const measured = <T>(value: T, confidence = 0.9): Measured<T> => ({
  value,
  confidence,
  moments: [{ atMs: 1200, frame: "0001.jpg" }],
});

export const PACE: PaceNumbers = {
  cutsPerMinute: 20,
  averageShotMs: 3000,
  medianShotMs: 2800,
  longestShotMs: 7000,
  hookCuts: 2,
  longestSilenceMs: 600,
  silenceShare: 0.05,
};

export const CAPTIONS: CaptionFinding = {
  position: "middle",
  centerY: 0.6,
  size: 0.08,
  wordsPerLine: 3,
  reveal: "line",
  uppercase: true,
  textColor: "#ffffff",
  highlightColor: "#ffe600",
  highlightBox: false,
  strokeColor: "#000000",
  plateColor: null,
  plateOpacity: 0,
  bold: true,
  coverage: 0.9,
};

export const TITLE: TitleFinding = {
  x: 0.5,
  y: 0.3,
  size: 0.1,
  uppercase: true,
  bold: true,
  textColor: "#ffe600",
  plateColor: null,
  durationMs: 2500,
  opening: true,
};

export const LAYOUT: LayoutFinding = {
  aspect: "9:16",
  padding: 0,
  radius: 0,
  background: { type: "color", color: "#101010" },
  camera: null,
};

export const ZOOMS: ZoomFinding = {
  zoomsPerMinute: 4,
  kind: "quick",
  strength: 1.4,
  durationMs: 400,
};

export const THUMBNAIL: ThumbnailFinding = {
  colour: {
    brightness: 0.4,
    contrast: 0.7,
    saturation: 0.6,
    warmth: 0.2,
    palette: ["#101828", "#ffd600"],
  },
  text: {
    words: 3,
    share: 0.2,
    x: 0.3,
    y: 0.25,
    size: 0.2,
    textColor: "#ffd600",
    strokeColor: "#000000",
    plateColor: null,
    uppercase: true,
    bold: true,
  },
  subject: { x: 0.75, y: 0.6, width: 0.4, height: 0.8 },
};

export const videoOf = (
  id: string,
  parts: {
    pace?: Partial<PaceNumbers>;
    captions?: Partial<CaptionFinding> | null;
    titles?: Partial<TitleFinding>[];
    layout?: Partial<LayoutFinding>;
    /** Left out: this video was read before zooms were looked for. */
    zooms?: Partial<ZoomFinding> | null;
    /** LUFS; left out: no sound was measured. */
    loudness?: number;
    /** Left out: no thumbnail was measured. */
    thumbnail?: Partial<ThumbnailFinding>;
    confidence?: number;
  } = {}
): VideoReference => {
  const sure = parts.confidence ?? 0.9;
  const measurement: ReferenceMeasurement = {
    measureVersion: 1,
    durationMs: LENGTH_MS,
    width: 1080,
    height: 1920,
    pace: measured({ ...PACE, ...parts.pace }, sure),
    captions:
      parts.captions === null
        ? null
        : measured({ ...CAPTIONS, ...parts.captions }, sure),
    titles: (parts.titles ?? [{}]).map((title) =>
      measured({ ...TITLE, ...title }, sure)
    ),
    layout: measured({ ...LAYOUT, ...parts.layout }, sure),
    colour: null,
    sound:
      parts.loudness === undefined
        ? null
        : measured({ loudness: parts.loudness, loudnessRange: 6 }, sure),
    ...(parts.zooms === undefined
      ? {}
      : {
          zooms: parts.zooms && measured({ ...ZOOMS, ...parts.zooms }, sure),
        }),
  };
  return {
    id,
    title: `Video ${id}`,
    source: { type: "file", path: `C:/videos/${id}.mp4` },
    addedAt: "2027-01-02T00:00:00Z",
    status: "ready",
    measurement,
    ...(parts.thumbnail
      ? {
          thumbnail: {
            from: "link" as const,
            found: {
              value: { ...THUMBNAIL, ...parts.thumbnail },
              confidence: sure,
              moments: [],
            },
          },
        }
      : {}),
  };
};
