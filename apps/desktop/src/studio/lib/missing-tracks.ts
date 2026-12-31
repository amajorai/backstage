// A recording that opens without some of its files: the message, and the
// project an export makes from what is left.

import type { EditorMediaUrls } from "@/studio/stores/video-editor-store";
import type { RecordingProject, StudioSources } from "@/studio/types";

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

/**
 * The project without the camera and sound files that are gone (`exists`
 * says no), so an export makes what the editor shows. A file that could not
 * be checked stays: the export then says what is wrong with it.
 */
export const withoutMissingTracks = async (
  project: RecordingProject,
  exists: (fileName: string) => Promise<boolean>
): Promise<RecordingProject> => {
  const sources = { ...project.sources };
  for (const [track] of TRACK_NAMES) {
    const file = sources[track]?.path;
    if (file && !(await exists(file).catch(() => true))) {
      delete sources[track];
    }
  }
  return { ...project, sources };
};
