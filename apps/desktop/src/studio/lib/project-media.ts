// What an editor of a project needs from its folder: the addresses of the
// media files and the recorded cursor.

import { logger } from "@/lib/logger";
import {
  loadCursorTrack,
  mediaExists,
  mediaUrl,
} from "@/studio/lib/project-storage";
import type { EditorMediaUrls } from "@/studio/stores/video-editor-store";
import type {
  CursorTrackFile,
  RecordingProject,
  StudioProject,
} from "@/studio/types";

const urlIfPresent = async (
  projectDir: string,
  fileName: string | undefined
): Promise<string | null> => {
  if (!fileName) {
    return null;
  }
  if (!(await mediaExists(projectDir, fileName))) {
    return null;
  }
  return await mediaUrl(projectDir, fileName);
};

/** Null for each track the project has not, or whose file is gone. */
export const loadMediaUrls = async (
  projectDir: string,
  { sources }: RecordingProject
): Promise<EditorMediaUrls> => {
  const [display, camera, microphone, systemAudio] = await Promise.all([
    mediaUrl(projectDir, sources.display.path),
    urlIfPresent(projectDir, sources.camera?.path),
    urlIfPresent(projectDir, sources.microphone?.path),
    urlIfPresent(projectDir, sources.systemAudio?.path),
  ]);
  return { display, camera, microphone, systemAudio };
};

export const loadCursorSafely = async (
  projectDir: string,
  project: StudioProject
): Promise<CursorTrackFile | null> => {
  try {
    return await loadCursorTrack(projectDir, project);
  } catch (error) {
    // Without cursor data the video still edits; only the drawn cursor is lost.
    logger.warn(
      { err: error, projectDir },
      "[VideoEditor] Cursor track unreadable"
    );
    return null;
  }
};
