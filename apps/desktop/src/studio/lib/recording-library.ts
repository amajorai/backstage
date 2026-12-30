// The recordings library: what the gallery, the trash and the tab strip know
// about each recording project. Pure: no Tauri, no DOM (unit-tested in
// `__tests__/recording-library.test.ts`). The store that reads and writes the
// database and the project folders is `stores/use-recordings-store.ts`.
//
// `project.json` stays the source of truth for a project's name and edit.
// The `recordings` table (lib/db.ts, schema 10) is an index for listing,
// sorting and the trash; a project folder that the table does not know yet
// (a crash between writing the project and the row, a recording made by an
// agent) is picked up by the folder scan.

import { outputDuration } from "@/studio/lib/timeline";
import type { StudioProject } from "@/studio/types";

export const POSTER_FILE_NAME = "poster.jpg";

export interface RecordingItem {
  /** The project id, which is also the name of its folder. */
  id: string;
  name: string;
  /** Absolute path of the project folder. */
  projectDir: string;
  kind: "recording" | "imported";
  /** Epoch ms. */
  createdAt: number;
  updatedAt: number;
  /** Length of the edited video (after cuts and speed changes). */
  durationMs: number;
  width: number;
  height: number;
  /** File name of the poster image inside the project folder, if one was saved. */
  posterPath: string | null;
  /** Epoch ms it went to the trash; null while in the library. */
  deletedAt: number | null;
}

/** Row shape of the `recordings` table (SQLite has no booleans or nulls types). */
export interface RecordingRow {
  id: string;
  name: string;
  projectDir: string;
  kind: string | null;
  createdAt: number;
  updatedAt: number;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  posterPath: string | null;
  deletedAt: number | null;
}

const toEpochMs = (iso: string | undefined, fallback: number): number => {
  const value = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(value) ? value : fallback;
};

const finiteOr = (
  value: number | null | undefined,
  fallback: number
): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

/** A library entry for a project read from its folder. */
export const recordingItemFromProject = (
  project: StudioProject,
  projectDir: string,
  extras: {
    posterPath?: string | null;
    deletedAt?: number | null;
    now?: number;
  } = {}
): RecordingItem => {
  const now = extras.now ?? Date.now();
  const createdAt = toEpochMs(project.createdAt, now);
  const { display } = project.sources;
  return {
    id: project.id,
    name: project.name,
    projectDir,
    kind: project.kind === "imported" ? "imported" : "recording",
    createdAt,
    updatedAt: toEpochMs(project.updatedAt, createdAt),
    durationMs: Math.max(0, Math.round(outputDuration(project.edit.clips))),
    // A blank project has no recording, so no picture size of its own.
    width: finiteOr(display?.width, 0),
    height: finiteOr(display?.height, 0),
    posterPath: extras.posterPath ?? null,
    deletedAt: extras.deletedAt ?? null,
  };
};

export const recordingItemFromRow = (row: RecordingRow): RecordingItem => ({
  id: row.id,
  name: row.name,
  projectDir: row.projectDir,
  kind: row.kind === "imported" ? "imported" : "recording",
  createdAt: finiteOr(row.createdAt, 0),
  updatedAt: finiteOr(row.updatedAt, finiteOr(row.createdAt, 0)),
  durationMs: finiteOr(row.durationMs, 0),
  width: finiteOr(row.width, 0),
  height: finiteOr(row.height, 0),
  posterPath: row.posterPath || null,
  deletedAt: typeof row.deletedAt === "number" ? row.deletedAt : null,
});

export interface MergeResult {
  /** Every known recording, in the order of `sortRecordings`. */
  items: RecordingItem[];
  /** Entries the table did not have yet. */
  added: RecordingItem[];
  /** Entries whose name, length, size or folder changed on disk. */
  changed: RecordingItem[];
}

const sameListing = (a: RecordingItem, b: RecordingItem): boolean =>
  a.name === b.name &&
  a.projectDir === b.projectDir &&
  a.durationMs === b.durationMs &&
  a.width === b.width &&
  a.height === b.height &&
  a.updatedAt === b.updatedAt &&
  a.posterPath === b.posterPath;

/**
 * Folds what the folder scan found into what the table knows. The folder
 * wins for everything `project.json` holds (name, length, size); the table
 * keeps the trash state and the poster when the scan did not see one. A row
 * whose folder was not found stays: the folder may be on a drive that is
 * not mounted, and the editor says so when it is opened.
 */
export const mergeScanned = (
  known: readonly RecordingItem[],
  scanned: readonly RecordingItem[]
): MergeResult => {
  const byId = new Map(known.map((item) => [item.id, item]));
  const added: RecordingItem[] = [];
  const changed: RecordingItem[] = [];
  for (const found of scanned) {
    const existing = byId.get(found.id);
    if (!existing) {
      byId.set(found.id, found);
      added.push(found);
      continue;
    }
    const merged: RecordingItem = {
      ...found,
      createdAt: existing.createdAt || found.createdAt,
      posterPath: found.posterPath ?? existing.posterPath,
      deletedAt: existing.deletedAt,
    };
    if (!sameListing(existing, merged)) {
      changed.push(merged);
    }
    byId.set(found.id, merged);
  }
  return { items: sortRecordings([...byId.values()]), added, changed };
};

/**
 * What the library shows after a read of the table or the folder. The read
 * takes a while: what was added, changed or deleted since `before` is newer
 * than what it found, so that stays as it is `now`.
 */
export const keepNewer = (
  before: readonly RecordingItem[],
  now: readonly RecordingItem[],
  found: readonly RecordingItem[]
): RecordingItem[] => {
  const old = new Set(before);
  const newer = now.filter((item) => !old.has(item));
  const here = new Set(now.map((item) => item.id));
  const skip = new Set([
    ...newer.map((item) => item.id),
    ...before.filter((item) => !here.has(item.id)).map((item) => item.id),
  ]);
  return sortRecordings([
    ...found.filter((item) => !skip.has(item.id)),
    ...newer,
  ]);
};

/** Newest first, like the gallery's default order. */
export const sortRecordings = (
  items: readonly RecordingItem[]
): RecordingItem[] =>
  [...items].sort(
    (a, b) => b.createdAt - a.createdAt || a.name.localeCompare(b.name)
  );

/** Recordings in the library (not in the trash) whose name matches `query`. */
export const visibleRecordings = (
  items: readonly RecordingItem[],
  query: string
): RecordingItem[] => {
  const needle = query.trim().toLowerCase();
  return items.filter(
    (item) =>
      item.deletedAt === null &&
      (needle === "" || item.name.toLowerCase().includes(needle))
  );
};

export const trashedRecordings = (
  items: readonly RecordingItem[]
): RecordingItem[] =>
  items
    .filter((item) => item.deletedAt !== null)
    .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));

const TRAILING_SEPARATORS = /[\\/]+$/;
const PLAIN_FOLDER_NAME = /^[a-z0-9_-]{1,64}$/;

const trimSeparators = (path: string): string =>
  path.replace(TRAILING_SEPARATORS, "");

/**
 * Path of a file inside a folder, with the folder's own separator. Sync, so
 * a gallery tile can build its poster URL while it renders.
 */
export const fileInDir = (dir: string, fileName: string): string => {
  const separator = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
  return `${trimSeparators(dir)}${separator}${fileName}`;
};

const comparable = (path: string): string =>
  trimSeparators(path.replaceAll("\\", "/")).toLowerCase();

/**
 * True when `projectDir` is a direct child of `root` with a plain folder
 * name. Checked before a folder is deleted for good, so a damaged row can
 * never point the delete at anything else.
 */
export const isProjectDirInside = (
  projectDir: string,
  root: string
): boolean => {
  const dir = comparable(projectDir);
  const base = comparable(root);
  if (!(base && dir.startsWith(`${base}/`))) {
    return false;
  }
  const name = dir.slice(base.length + 1);
  return PLAIN_FOLDER_NAME.test(name);
};

/** Duration badge text: `0:42`, `12:05`, `1:02:03`. */
export const formatRecordingDuration = (ms: number): string => {
  const totalSeconds = Math.round(Math.max(0, ms) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = (totalSeconds % 60).toString().padStart(2, "0");
  return hours > 0
    ? `${hours}:${minutes.toString().padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
};
