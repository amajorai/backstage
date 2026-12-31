// The message when a recording opens without some of its files. Pure.

import type { EditorMediaUrls } from "@/studio/stores/video-editor-store";
import type { StudioSources } from "@/studio/types";

const TRACK_NAMES = [
  ["camera", "camera"],
  ["microphone", "microphone"],
  ["systemAudio", "system audio"],
] as const;

/**
 * Names the tracks the recording says it has but whose file is gone (`media`
 * holds null for them), or null when every file is there.
 */
export const missingTracksMessage = (
  sources: StudioSources,
  media: Pick<EditorMediaUrls, "camera" | "microphone" | "systemAudio">
): string | null => {
  const names = TRACK_NAMES.filter(
    ([track]) => sources[track] && !media[track]
  ).map(([, name]) => name);
  if (names.length === 0) {
    return null;
  }
  if (names.length === 1) {
    return `The ${names[0]} file is no longer in the project folder. The recording opens without it.`;
  }
  const list = `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `The ${list} files are no longer in the project folder. The recording opens without them.`;
};
