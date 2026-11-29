// The recordings library (screen recordings and imported videos). Keeps the
// `recordings` table (lib/db.ts) in step with the project folders under
// `<appData>/recordings/`. Pure merging and naming rules are in
// `studio/lib/recording-library.ts`.

import { appDataDir, join } from "@tauri-apps/api/path";
import { exists, readDir, remove } from "@tauri-apps/plugin-fs";
import { create } from "zustand";
import { getDb } from "@/lib/db";
import { logger } from "@/lib/logger";
import { openEditorFor } from "@/studio/lib/open-editors";
import { loadProject, saveProject } from "@/studio/lib/project-storage";
import {
  isProjectDirInside,
  mergeScanned,
  POSTER_FILE_NAME,
  type RecordingItem,
  type RecordingRow,
  recordingItemFromProject,
  recordingItemFromRow,
  sortRecordings,
} from "@/studio/lib/recording-library";
import type { StudioProject } from "@/studio/types";

const RECORDINGS_FOLDER = "recordings";

interface RecordingsState {
  /** Every recording, the trashed ones included (`deletedAt` set). */
  items: RecordingItem[];
  isLoaded: boolean;
  dbError: string | null;

  /** Reads the table, then scans the recordings folder for projects it lacks. */
  load: () => Promise<void>;
  /** True for a recording that is in the library (not trashed, not gone). */
  isActive: (projectId: string) => boolean;
  /** Adds a project that was just recorded or imported (and saves its poster). */
  addProject: (
    projectDir: string,
    project: StudioProject
  ) => Promise<RecordingItem>;
  /** Re-reads a project's `project.json` (after the editor changed it). */
  refreshProject: (projectId: string) => Promise<void>;
  /** Renames from the gallery: writes `project.json` (or the open editor). */
  rename: (projectId: string, name: string) => Promise<void>;
  /** The editor renamed the project; only the index follows. */
  noteRenamed: (projectId: string, name: string) => Promise<void>;
  moveToTrash: (projectId: string) => Promise<void>;
  restore: (projectId: string) => Promise<void>;
  /** Deletes the project folder and its row for good. */
  deleteForever: (projectId: string) => Promise<void>;
}

export const recordingsRoot = async (): Promise<string> =>
  join(await appDataDir(), RECORDINGS_FOLDER);

const upsertRow = async (item: RecordingItem): Promise<void> => {
  const database = await getDb();
  await database.execute(
    `INSERT OR IGNORE INTO recordings
      (id, name, projectDir, kind, createdAt, updatedAt, durationMs, width, height, posterPath, deletedAt)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      item.id,
      item.name,
      item.projectDir,
      item.kind,
      item.createdAt,
      item.updatedAt,
      item.durationMs,
      item.width,
      item.height,
      item.posterPath,
      item.deletedAt,
    ]
  );
  await database.execute(
    `UPDATE recordings SET name = $1, projectDir = $2, kind = $3, updatedAt = $4,
      durationMs = $5, width = $6, height = $7, posterPath = $8 WHERE id = $9`,
    [
      item.name,
      item.projectDir,
      item.kind,
      item.updatedAt,
      item.durationMs,
      item.width,
      item.height,
      item.posterPath,
      item.id,
    ]
  );
};

const setDeletedAt = async (
  projectId: string,
  deletedAt: number | null
): Promise<void> => {
  const database = await getDb();
  await database.execute("UPDATE recordings SET deletedAt = $1 WHERE id = $2", [
    deletedAt,
    projectId,
  ]);
};

const readProjectItem = async (
  projectDir: string
): Promise<RecordingItem | null> => {
  try {
    const project = await loadProject(projectDir);
    const posterPath = (await exists(await join(projectDir, POSTER_FILE_NAME)))
      ? POSTER_FILE_NAME
      : null;
    return recordingItemFromProject(project, projectDir, { posterPath });
  } catch {
    // No project.json yet (a recording still running or one that crashed
    // before it was saved), or a damaged one: not listed.
    return null;
  }
};

/** Every project folder under the recordings folder that has a readable project. */
const scanFolder = async (): Promise<RecordingItem[]> => {
  const root = await recordingsRoot();
  if (!(await exists(root))) {
    return [];
  }
  const entries = await readDir(root);
  const found = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory)
      .map(async (entry) => readProjectItem(await join(root, entry.name)))
  );
  return found.filter((item): item is RecordingItem => item !== null);
};

const loadRows = async (): Promise<RecordingItem[]> => {
  const database = await getDb();
  const rows = await database.select<RecordingRow[]>(
    "SELECT id, name, projectDir, kind, createdAt, updatedAt, durationMs, width, height, posterPath, deletedAt FROM recordings"
  );
  return rows.map(recordingItemFromRow);
};

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const useRecordingsStore = create<RecordingsState>()((set, get) => {
  const replace = (item: RecordingItem): void => {
    set((state) => ({
      items: sortRecordings([
        ...state.items.filter((existing) => existing.id !== item.id),
        item,
      ]),
    }));
  };

  const patch = (projectId: string, change: Partial<RecordingItem>): void => {
    set((state) => ({
      items: state.items.map((item) =>
        item.id === projectId ? { ...item, ...change } : item
      ),
    }));
  };

  const persist = async (item: RecordingItem, what: string): Promise<void> => {
    try {
      await upsertRow(item);
    } catch (error) {
      logger.error({ err: error, projectId: item.id }, `[Recordings] ${what}`);
      set({ dbError: messageOf(error) });
    }
  };

  return {
    items: [],
    isLoaded: false,
    dbError: null,

    load: async () => {
      let known: RecordingItem[] = [];
      try {
        known = await loadRows();
      } catch (error) {
        logger.error({ err: error }, "[Recordings] Failed to read the table");
        set({ dbError: messageOf(error) });
      }
      // Rows first, so the gallery shows something while the folder is read.
      set({ items: sortRecordings(known) });
      let scanned: RecordingItem[] = [];
      try {
        scanned = await scanFolder();
      } catch (error) {
        logger.warn({ err: error }, "[Recordings] Folder scan failed");
      }
      const merged = mergeScanned(known, scanned);
      set({ items: merged.items, isLoaded: true });
      for (const item of [...merged.added, ...merged.changed]) {
        await persist(item, "Failed to index a project");
      }
    },

    isActive: (projectId) =>
      get().items.some(
        (item) => item.id === projectId && item.deletedAt === null
      ),

    addProject: async (projectDir, project) => {
      const item = recordingItemFromProject(project, projectDir);
      replace(item);
      await persist(item, "Failed to add a project");
      // The poster is best effort: without it the tile shows the video.
      try {
        const { savePoster } = await import("@/studio/lib/poster");
        const posterPath = await savePoster(projectDir, project);
        const withPoster = { ...item, posterPath };
        patch(item.id, { posterPath });
        await persist(withPoster, "Failed to save the poster path");
        return withPoster;
      } catch (error) {
        logger.warn(
          { err: error, projectId: item.id },
          "[Recordings] No poster"
        );
        return item;
      }
    },

    refreshProject: async (projectId) => {
      const current = get().items.find((item) => item.id === projectId);
      if (!current) {
        return;
      }
      const fresh = await readProjectItem(current.projectDir);
      if (!fresh) {
        return;
      }
      const merged = mergeScanned([current], [fresh]);
      const next = merged.items[0];
      if (merged.changed.length > 0 && next) {
        replace(next);
        await persist(next, "Failed to refresh a project");
      }
    },

    rename: async (projectId, name) => {
      const trimmed = name.trim();
      const current = get().items.find((item) => item.id === projectId);
      if (!(current && trimmed) || trimmed === current.name) {
        return;
      }
      const editor = openEditorFor(projectId);
      if (editor) {
        // The open editor owns project.json while it is mounted.
        editor.getState().rename(trimmed);
      } else {
        const project = await loadProject(current.projectDir);
        await saveProject(current.projectDir, { ...project, name: trimmed });
      }
      await get().noteRenamed(projectId, trimmed);
    },

    noteRenamed: async (projectId, name) => {
      const current = get().items.find((item) => item.id === projectId);
      if (!current || current.name === name) {
        return;
      }
      const next = { ...current, name, updatedAt: Date.now() };
      replace(next);
      await persist(next, "Failed to rename a project");
    },

    moveToTrash: async (projectId) => {
      const deletedAt = Date.now();
      patch(projectId, { deletedAt });
      try {
        await setDeletedAt(projectId, deletedAt);
      } catch (error) {
        logger.error({ err: error, projectId }, "[Recordings] Trash failed");
        set({ dbError: messageOf(error) });
      }
    },

    restore: async (projectId) => {
      patch(projectId, { deletedAt: null });
      try {
        await setDeletedAt(projectId, null);
      } catch (error) {
        logger.error({ err: error, projectId }, "[Recordings] Restore failed");
        set({ dbError: messageOf(error) });
      }
    },

    deleteForever: async (projectId) => {
      const current = get().items.find((item) => item.id === projectId);
      if (!current) {
        return;
      }
      const root = await recordingsRoot();
      if (!isProjectDirInside(current.projectDir, root)) {
        throw new Error(
          "This recording is not in the recordings folder, so it was not deleted."
        );
      }
      if (await exists(current.projectDir)) {
        await remove(current.projectDir, { recursive: true });
      }
      set((state) => ({
        items: state.items.filter((item) => item.id !== projectId),
      }));
      try {
        const database = await getDb();
        await database.execute("DELETE FROM recordings WHERE id = $1", [
          projectId,
        ]);
      } catch (error) {
        logger.error({ err: error, projectId }, "[Recordings] Delete failed");
        set({ dbError: messageOf(error) });
      }
    },
  };
});
