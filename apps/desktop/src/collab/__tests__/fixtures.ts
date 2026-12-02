import {
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_CAMERA_SETTINGS,
  DEFAULT_CAPTION_SETTINGS,
  DEFAULT_CURSOR_SETTINGS,
  DEFAULT_FRAME_STYLE,
  DEFAULT_ZOOM_SETTINGS,
  type VideoEdit,
} from "@/studio/types";

/** Length of the recording every test project uses. */
export const DURATION_MS = 60_000;

/** A two-clip project with one zoom; ids are fixed so tests can name them. */
export const sampleEdit = (): VideoEdit => ({
  frame: {
    ...DEFAULT_FRAME_STYLE,
    background: { type: "gradient", from: "#111111", to: "#222222", angle: 90 },
  },
  clips: [
    { id: "clip-a", sourceStart: 0, sourceEnd: 20_000, speed: 1 },
    { id: "clip-b", sourceStart: 25_000, sourceEnd: 60_000, speed: 1 },
  ],
  zoom: { ...DEFAULT_ZOOM_SETTINGS },
  zooms: [
    {
      id: "zoom-1",
      start: 2000,
      end: 5000,
      scale: 2,
      focus: { mode: "cursor" },
      origin: "auto",
    },
  ],
  cursor: { ...DEFAULT_CURSOR_SETTINGS },
  camera: { ...DEFAULT_CAMERA_SETTINGS },
  audio: { ...DEFAULT_AUDIO_SETTINGS },
  captions: { ...DEFAULT_CAPTION_SETTINGS },
});

/** Checks the editor's invariants; returns the broken ones. */
export const invariantErrors = (
  edit: VideoEdit,
  durationMs: number
): string[] => {
  const errors: string[] = [];
  if (edit.clips.length === 0) {
    errors.push("no clips");
  }
  let clipCursor = 0;
  for (const clip of edit.clips) {
    if (clip.sourceStart < clipCursor || clip.sourceEnd > durationMs) {
      errors.push(`clip ${clip.id} overlaps or leaves the source`);
    }
    if (clip.sourceEnd <= clip.sourceStart) {
      errors.push(`clip ${clip.id} is empty`);
    }
    clipCursor = clip.sourceEnd;
  }
  let zoomCursor = 0;
  for (const zoom of edit.zooms) {
    if (zoom.start < zoomCursor || zoom.end > durationMs) {
      errors.push(`zoom ${zoom.id} overlaps or leaves the source`);
    }
    zoomCursor = zoom.end;
  }
  return errors;
};
