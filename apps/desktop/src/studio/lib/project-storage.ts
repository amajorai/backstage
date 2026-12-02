// Reading and writing a recording project folder:
//   <projectDir>/project.json   StudioProject (versioned, migrated on read)
//   <projectDir>/cursor.json    CursorTrackFile (versioned, migrated on read)
//   <projectDir>/<media files>  display.mp4, camera.mp4, mic.m4a, ...
//
// Every read goes through the migration pipeline of `studio/types.ts`, every
// write carries the current `schemaVersion` and a fresh `updatedAt`.

import { convertFileSrc } from "@tauri-apps/api/core";
import { isAbsolute, join } from "@tauri-apps/api/path";
import {
  exists,
  readTextFile,
  rename,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import {
  type CursorTrackFile,
  migrateCursorTrackFile,
  migrateStudioProject,
  STUDIO_PROJECT_SCHEMA_VERSION,
  type StudioProject,
} from "@/studio/types";

export const PROJECT_FILE_NAME = "project.json";
const TEMP_SUFFIX = ".tmp";

export class ProjectFileMissingError extends Error {
  readonly path: string;

  constructor(path: string) {
    super(`The recording file is missing: ${path}`);
    this.name = "ProjectFileMissingError";
    this.path = path;
  }
}

/** Absolute path of a file inside the project folder (absolute paths pass through). */
export const projectPath = async (
  projectDir: string,
  fileName: string
): Promise<string> => {
  if (await isAbsolute(fileName)) {
    return fileName;
  }
  return await join(projectDir, fileName);
};

/**
 * Reads `project.json`. Throws `ProjectFileMissingError` when it does not
 * exist, `UnsupportedSchemaError` (from `migrateStudioProject`) when a newer
 * app version wrote it, and a plain `Error` when it is not valid JSON.
 */
export const loadProject = async (
  projectDir: string
): Promise<StudioProject> => {
  const path = await join(projectDir, PROJECT_FILE_NAME);
  if (!(await exists(path))) {
    throw new ProjectFileMissingError(path);
  }
  const text = await readTextFile(path);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`The project file is damaged and cannot be read: ${path}`);
  }
  return migrateStudioProject(data);
};

/**
 * Writes `project.json` through a temporary file and a rename, so a crash in
 * the middle of a save never leaves a half-written project. Returns the
 * project exactly as written (current schema, new `updatedAt`).
 */
export const saveProject = async (
  projectDir: string,
  project: StudioProject
): Promise<StudioProject> => {
  // Run the written data through the same pipeline a read uses, so what is on
  // disk is always something this version can open again.
  const normalized = migrateStudioProject({
    ...project,
    schemaVersion: STUDIO_PROJECT_SCHEMA_VERSION,
  });
  const toWrite: StudioProject = {
    ...normalized,
    schemaVersion: STUDIO_PROJECT_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
  };
  const path = await join(projectDir, PROJECT_FILE_NAME);
  const tempPath = `${path}${TEMP_SUFFIX}`;
  await writeTextFile(tempPath, JSON.stringify(toWrite, null, 2));
  await rename(tempPath, path);
  return toWrite;
};

/**
 * Reads the cursor telemetry of a project, or null when the project has none
 * or the file is gone (the editor then simply draws no cursor).
 */
export const loadCursorTrack = async (
  projectDir: string,
  project: StudioProject
): Promise<CursorTrackFile | null> => {
  const fileName = project.sources.cursorPath;
  if (!fileName) {
    return null;
  }
  const path = await projectPath(projectDir, fileName);
  if (!(await exists(path))) {
    return null;
  }
  const text = await readTextFile(path);
  return migrateCursorTrackFile(JSON.parse(text));
};

/** True when a media file of the project is on disk. */
export const mediaExists = async (
  projectDir: string,
  fileName: string
): Promise<boolean> => exists(await projectPath(projectDir, fileName));

/** URL a `<video>`, `<audio>` or `<img>` element can load (Tauri asset protocol). */
export const mediaUrl = async (
  projectDir: string,
  fileName: string
): Promise<string> => convertFileSrc(await projectPath(projectDir, fileName));
