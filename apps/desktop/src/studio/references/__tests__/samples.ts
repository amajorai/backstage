// A reference video before it is read, and the raw numbers ffmpeg gives for
// one, for the tests of this folder.

import type { RawReference } from "@/studio/lib/native-reference";
import type { VideoReference } from "@/studio/references/types";

export const waiting = (id: string, minute = 0): VideoReference => ({
  id,
  title: `Video ${id}`,
  source: { type: "file", path: `C:/videos/${id}.mp4` },
  addedAt: new Date(Date.UTC(2027, 0, 2, 0, minute)).toISOString(),
  status: "waiting",
});

/** One minute with a still every 15 seconds; the second is listed twice. */
export const rawVideo = (): RawReference => ({
  durationMs: 60_000,
  width: 1080,
  height: 1920,
  fps: 30,
  hasAudio: true,
  scenes: [],
  frames: [
    { atMs: 0, name: "f_00000000.jpg", burst: 0 },
    { atMs: 15_000, name: "f_00015000.jpg", burst: 0 },
    { atMs: 15_000, name: "f_00015000.jpg", burst: 1 },
    { atMs: 30_000, name: "f_00030000.jpg", burst: 0 },
    { atMs: 45_000, name: "f_00045000.jpg", burst: 0 },
  ],
  silences: [],
  loudness: null,
});

export const VIDEO_A = "aaaaaaaaaa1";
export const VIDEO_B = "bbbbbbbbbb2";

/** A YouTube link before Gemini watched it. */
export const waitingLink = (
  id: string,
  videoId: string,
  minute = 0
): VideoReference => ({
  ...waiting(id, minute),
  source: {
    type: "link",
    url: `https://www.youtube.com/watch?v=${videoId}`,
    videoId,
  },
});

/** A made-up answer about a video of one minute, as `ANSWER_SCHEMA` asks. */
export const geminiAnswer = () => ({
  watched: true,
  videoLength: "01:00",
  cuts: {
    count: 11,
    inFirstFiveSeconds: 2,
    typicalShotSeconds: 4,
    longestShotSeconds: 12,
    sure: "sure",
    examples: ["00:03", "00:10"],
  },
  captions: {
    shown: true,
    position: "bottom",
    size: "large",
    wordsPerLine: 3,
    reveal: "word",
    uppercase: true,
    bold: true,
    textColor: "#FFFFFF",
    spokenWordColor: "#ffcc00",
    spokenWordOnBox: false,
    outlineColor: "#000000",
    boxColor: null,
    percentOfVideo: 90,
    sure: "sure",
    examples: ["00:05"],
  },
  titles: [
    {
      start: "00:01",
      end: "00:04",
      place: "top",
      size: "huge",
      uppercase: false,
      bold: true,
      textColor: "#ffffff",
      boxColor: null,
      sure: "likely",
    },
  ],
  layout: {
    shape: "9:16",
    border: "none",
    roundedCorners: false,
    borderFill: "none",
    borderColors: [],
    camera: "none",
    cameraCorner: "top-left",
    cameraSize: "small",
    sure: "sure",
    examples: [],
  },
  colours: {
    brightness: "bright",
    contrast: "strong",
    saturation: "vivid",
    warmth: "warm",
    palette: ["#ff0000", "#00ff00"],
    sure: "unsure",
    examples: [],
  },
});
