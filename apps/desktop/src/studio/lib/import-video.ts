// "Import video": any video file becomes a new project whose screen track is
// the file, re-encoded by Rust (`studio_import_video`) so the editor can seek
// it frame by frame. The project is written like a fresh recording's, with
// `kind: "imported"`.

import { appDataDir, join } from "@tauri-apps/api/path";
import { open } from "@tauri-apps/plugin-dialog";
import { mkdir, remove, writeFile } from "@tauri-apps/plugin-fs";
import { IMAGE_EXTENSIONS } from "@/lib/image-file-utils";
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

/** Lower-case extension of a file name, without the dot ("" when none). */
export const fileExtension = (name: string): string => {
  const fileName = name.split(PATH_SEPARATORS).pop() ?? "";
  const dot = fileName.lastIndexOf(".");
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : "";
};

/** True for a file the importer takes: a known video extension, or a video MIME type. */
export const isImportableVideo = (file: {
  name: string;
  type?: string;
}): boolean =>
  IMPORT_VIDEO_EXTENSIONS.includes(fileExtension(file.name)) ||
  (file.type?.startsWith("video/") ?? false);

export interface DroppedFiles<T> {
  /** Imported as video projects. */
  videos: T[];
  /** Added to the gallery as images. */
  images: T[];
  /** Neither: the drop says they were not added. */
  unsupported: T[];
}

/** Sorts dropped files into videos, images and the rest, in drop order. */
export const splitDroppedFiles = <T extends { name: string; type?: string }>(
  files: readonly T[]
): DroppedFiles<T> => {
  const groups: DroppedFiles<T> = { videos: [], images: [], unsupported: [] };
  for (const file of files) {
    if (isImportableVideo(file)) {
      groups.videos.push(file);
    } else if (IMAGE_EXTENSIONS.includes(fileExtension(file.name))) {
      groups.images.push(file);
    } else {
      groups.unsupported.push(file);
    }
  }
  return groups;
};

/** Names shown before "and N more" in the drop warning. */
const NAMED_FILES = 3;

/**
 * The sentence naming dropped files that are neither images nor videos, or
 * null when every file was taken.
 */
export const unsupportedDropMessage = (
  names: readonly string[]
): string | null => {
  if (names.length === 0) {
    return null;
  }
  const shown = names.slice(0, NAMED_FILES).join(", ");
  const rest = names.length - NAMED_FILES;
  const list = rest > 0 ? `${shown} and ${rest} more` : shown;
  return `${list} ${names.length === 1 ? "was" : "were"} not added.`;
};

/** How one import ended. */
export type ImportOutcome =
  | "imported"
  | "cancelled"
  | "failed"
  | "tools-missing";

/**
 * Imports `items` one after the other and returns each outcome. Stops at the
 * first one that needs the video tools set up: the rest would fail the same
 * way, and the setup opens once.
 */
export const importInTurn = async <T>(
  items: readonly T[],
  importOne: (item: T) => Promise<ImportOutcome>
): Promise<ImportOutcome[]> => {
  const outcomes: ImportOutcome[] = [];
  for (const item of items) {
    const outcome = await importOne(item);
    outcomes.push(outcome);
    if (outcome === "tools-missing") {
      break;
    }
  }
  return outcomes;
};

/**
 * Largest dropped file that is copied for import. A drop hands the webview
 * the bytes, not a path, so the file passes through memory once.
 */
export const MAX_DROPPED_VIDEO_BYTES = 2 * 1024 * 1024 * 1024;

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

/** Throws `VideoToolsMissingError` when ffmpeg is not set up yet. */
export const ensureVideoTools = async (): Promise<void> => {
  const status = await ffmpegStatus();
  if (status.state !== "ready") {
    throw new VideoToolsMissingError();
  }
};

/** Imports a video file at an absolute path into a new project. */
const importFromPath = async (
  sourcePath: string,
  projectName: string
): Promise<ImportedVideo> => {
  const result = await importVideo({ sourcePath, projectName });
  const project = await saveProject(
    result.projectDir,
    buildImportedProject(result, projectName)
  );
  return { projectDir: result.projectDir, project };
};

const DROP_FOLDER = "studio-import";

/**
 * Imports a file dropped on the window. The bytes are written to a work
 * file under `<appData>/studio-import/`, imported (Rust re-encodes it into
 * the new project) and the work file is removed again.
 */
export const importDroppedVideo = async (
  file: File
): Promise<ImportedVideo> => {
  await ensureVideoTools();
  if (file.size > MAX_DROPPED_VIDEO_BYTES) {
    throw new Error(
      `${file.name} is larger than 2 GB. Use Import Video to Edit to pick it from disk instead.`
    );
  }
  const folder = await join(await appDataDir(), DROP_FOLDER);
  await mkdir(folder, { recursive: true });
  const extension = fileExtension(file.name) || "mp4";
  const workPath = await join(folder, `${crypto.randomUUID()}.${extension}`);
  try {
    await writeFile(workPath, new Uint8Array(await file.arrayBuffer()));
    return await importFromPath(workPath, projectNameFromPath(file.name));
  } finally {
    await remove(workPath).catch(() => undefined);
  }
};

/**
 * Asks for a video file and imports it. Resolves null when the user
 * cancelled the file dialog. Throws `VideoToolsMissingError` before asking
 * when ffmpeg is not ready.
 */
export const pickAndImportVideo = async (
  onPicked?: (name: string) => void
): Promise<ImportedVideo | null> => {
  await ensureVideoTools();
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
  return await importFromPath(picked, projectName);
};
