// The guest's own version of a recording, kept when they join a session: the
// session shows and saves the host's edit in place of theirs. It is a file in
// the project folder, so it is also there after the app restarts:
//   <projectDir>/before-session.json   { schemaVersion, versions }, newest last

import { join } from "@tauri-apps/api/path";
import {
  exists,
  readTextFile,
  rename,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import { logger } from "@/lib/logger";
import {
  migrateStudioProject,
  type StudioProject,
  UnsupportedSchemaError,
} from "@/studio/types";

export const OWN_VERSION_FILE_NAME = "before-session.json";
export const OWN_VERSION_SCHEMA_VERSION = 1;
/** Versions kept; the oldest go first. */
export const MAX_OWN_VERSIONS = 20;

const TEMP_SUFFIX = ".tmp";
const DAMAGED_SUFFIX = ".damaged";

export interface OwnVersion {
  /** ISO 8601. */
  savedAt: string;
  project: StudioProject;
}

/** The file calls this module makes, replaceable in tests. */
export interface OwnVersionFiles {
  join: (...parts: string[]) => Promise<string>;
  exists: (path: string) => Promise<boolean>;
  read: (path: string) => Promise<string>;
  write: (path: string, text: string) => Promise<void>;
  rename: (from: string, to: string) => Promise<void>;
}

const appFiles: OwnVersionFiles = {
  join: (...parts) => join(...parts),
  exists: (path) => exists(path),
  read: (path) => readTextFile(path),
  write: (path, text) => writeTextFile(path, text),
  rename: (from, to) => rename(from, to),
};

const parseVersions = (text: string): OwnVersion[] => {
  const file = JSON.parse(text) as {
    schemaVersion?: unknown;
    versions?: unknown;
  } | null;
  const { schemaVersion, versions } = file ?? {};
  if (typeof schemaVersion !== "number" || !Array.isArray(versions)) {
    throw new Error("Not a file with versions of a recording");
  }
  if (schemaVersion > OWN_VERSION_SCHEMA_VERSION) {
    throw new UnsupportedSchemaError(
      "Your earlier version of this recording",
      schemaVersion,
      OWN_VERSION_SCHEMA_VERSION
    );
  }
  return versions.map((version: { savedAt?: unknown; project?: unknown }) => ({
    savedAt: String(version.savedAt),
    project: migrateStudioProject(version.project),
  }));
};

/**
 * The versions kept for a project, oldest first. A damaged file is put aside
 * and counts as none; one from a newer app version throws, so it is never
 * written over.
 */
const readVersions = async (
  path: string,
  files: OwnVersionFiles
): Promise<OwnVersion[]> => {
  if (!(await files.exists(path))) {
    return [];
  }
  const text = await files.read(path);
  try {
    return parseVersions(text);
  } catch (error) {
    if (error instanceof UnsupportedSchemaError) {
      throw error;
    }
    logger.warn({ err: error, path }, "[OwnVersion] The file is damaged");
    await files.rename(path, `${path}${DAMAGED_SUFFIX}`);
    return [];
  }
};

/** The version kept last, or null. */
export const latestOwnVersion = async (
  projectDir: string,
  files: OwnVersionFiles = appFiles
): Promise<OwnVersion | null> => {
  const path = await files.join(projectDir, OWN_VERSION_FILE_NAME);
  return (await readVersions(path, files)).at(-1) ?? null;
};

/** Keeps `project` as it is now. Rejects when it could not be written. */
export const keepOwnVersion = async (
  projectDir: string,
  project: StudioProject,
  files: OwnVersionFiles = appFiles
): Promise<void> => {
  const path = await files.join(projectDir, OWN_VERSION_FILE_NAME);
  const versions = [
    ...(await readVersions(path, files)),
    { savedAt: new Date().toISOString(), project },
  ].slice(-MAX_OWN_VERSIONS);
  const text = JSON.stringify(
    { schemaVersion: OWN_VERSION_SCHEMA_VERSION, versions },
    null,
    2
  );
  await files.write(`${path}${TEMP_SUFFIX}`, text);
  await files.rename(`${path}${TEMP_SUFFIX}`, path);
};
