// "Import video": any video file becomes a new project whose screen track is
// the file, re-encoded by Rust (`studio_import_video`) so the editor can seek
// it frame by frame. The project is written like a fresh recording's, with
// `kind: "imported"`.

import { open } from "@tauri-apps/plugin-dialog";
import {
  ffmpegStatus,
  importVideo,
  type RecordingResult,
} from "@/studio/lib/native";
import { saveProject } from "@/studio/lib/project-storage";
import { buildRecordedProject } from "@/studio/recorder/finish-recording";
import type { StudioProject } from "@/studio/types";

export const IMPORT_VIDEO_EXTENSIONS = [
  "mp4",
  "mov",
  "m4v",
  "mkv",
  "webm",
  "avi",
  "wmv",
  "flv",
  "mpg",
  "mpeg",
  "ts",
];

/** The video tools (ffmpeg) are not set up yet; the record dialog sets them up. */
export class VideoToolsMissingError extends Error {
  constructor() {
    super("The video tools are not set up yet.");
    this.name = "VideoToolsMissingError";
  }
}

const PATH_SEPARATORS = /[\\/]/;

/** Project name from a file path: the file name without its extension. */
export const projectNameFromPath = (path: string): string => {
  const fileName = path.split(PATH_SEPARATORS).pop() ?? "";
  const dot = fileName.lastIndexOf(".");
  const base = (dot > 0 ? fileName.slice(0, dot) : fileName).trim();
  return base || "Imported video";
};

/** The project of an imported file: one clip over the whole video. */
export const buildImportedProject = (
  result: RecordingResult,
  projectName: string,
  now: Date = new Date()
): StudioProject => ({
  ...buildRecordedProject({
    result,
    projectName,
    headMs: 0,
    cursorTrack: null,
    now,
  }),
  kind: "imported",
});

export interface ImportedVideo {
  projectDir: string;
  project: StudioProject;
}

/**
 * Asks for a video file and imports it. Resolves null when the user
 * cancelled the file dialog. Throws `VideoToolsMissingError` before asking
 * when ffmpeg is not ready.
 */
export const pickAndImportVideo = async (
  onPicked?: (name: string) => void
): Promise<ImportedVideo | null> => {
  const status = await ffmpegStatus();
  if (status.state !== "ready") {
    throw new VideoToolsMissingError();
  }
  const picked = await open({
    multiple: false,
    directory: false,
    title: "Import a video",
    filters: [{ name: "Videos", extensions: IMPORT_VIDEO_EXTENSIONS }],
  });
  if (typeof picked !== "string" || !picked) {
    return null;
  }
  const projectName = projectNameFromPath(picked);
  onPicked?.(projectName);
  const result = await importVideo({ sourcePath: picked, projectName });
  const project = await saveProject(
    result.projectDir,
    buildImportedProject(result, projectName)
  );
  return { projectDir: result.projectDir, project };
};
