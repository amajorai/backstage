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
