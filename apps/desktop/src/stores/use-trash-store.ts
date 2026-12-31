import { create } from "zustand";
import { getDb } from "@/lib/db";
import { logger } from "@/lib/logger";
import { deleteRecovery } from "@/lib/revision-storage";
import { executeForIdChunks, insertRows } from "@/lib/sql-batch";
import {
  deleteFromTrash,
  loadTrashPreview,
  moveFilesToTrash,
  restoreFilesFromTrash,
  thumbnailFilesExist,
} from "@/lib/thumbnail-storage";
import type { TrashedProject } from "@/stores/gallery-store/types";
import {
  createPreviewLoader,
  type PreviewCache,
  removeItemsAndPreviews,
} from "@/stores/preview-cache";
import type { ProjectMeta } from "@/stores/project-meta";
import { useRevisionStore } from "@/stores/use-revision-store";

export interface TrashItem extends TrashedProject {
  deletedAt: number;
  // Lazy loaded
  previewUrl?: string;
}

interface TrashState {
  trashItems: TrashItem[];
  isLoaded: boolean;
  previewCache: PreviewCache;

  // Actions
  moveToTrash: (item: ProjectMeta) => Promise<void>;
  moveToTrashBatch: (items: ProjectMeta[]) => Promise<void>;
  restoreFromTrash: (id: string) => Promise<TrashItem | null>;
  restoreFromTrashBatch: (ids: string[]) => Promise<TrashItem[]>;
  // The ones below answer how many projects are gone. A project whose files
  // or saved versions could not be deleted stays in the trash.
  deletePermanently: (id: string) => Promise<number>;
  deletePermanentlyBatch: (ids: string[]) => Promise<number>;
  emptyTrash: () => Promise<number>;
  cleanupExpired: () => Promise<void>;
  loadFromDb: () => Promise<void>;
  loadPreviewForId: (id: string) => Promise<string | null>;
}

export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const TRASH_COLUMNS = [
  "id",
  "name",
  "deletedAt",
  "originalCreatedAt",
  "originalUpdatedAt",
  "canvasWidth",
  "canvasHeight",
] as const;

function toTrashItem(item: ProjectMeta, deletedAt: number): TrashItem {
  return {
    id: item.id,
    name: item.name,
    deletedAt,
    originalCreatedAt: item.createdAt,
    originalUpdatedAt: item.updatedAt,
    canvasWidth: item.canvasWidth,
    canvasHeight: item.canvasHeight,
  };
}

async function insertTrashRows(items: TrashItem[]): Promise<void> {
  const database = await getDb();
  await insertRows(
    database,
    "trash",
    TRASH_COLUMNS,
    items.map((item) => [
      item.id,
      item.name,
      item.deletedAt,
      item.originalCreatedAt,
      item.originalUpdatedAt,
      item.canvasWidth || null,
      item.canvasHeight || null,
    ])
  );
}

async function deleteTrashRows(ids: string[]): Promise<void> {
  const database = await getDb();
  await executeForIdChunks(
    database,
    ids,
    (list) => `DELETE FROM trash WHERE id IN (${list})`
  );
}

/**
 * Runs a file move or delete for every id. The ids it worked for come back;
 * a failed one is logged where it failed and keeps its entry.
 */
async function idsDone(
  ids: string[],
  change: (id: string) => Promise<void>
): Promise<string[]> {
  const results = await Promise.allSettled(ids.map((id) => change(id)));
  return ids.filter((_, i) => results[i]?.status === "fulfilled");
}

/**
 * The saved versions and the recovery copy hold the pictures too. A project
 * that is back in the gallery keeps them, also when its old trash row stayed.
 * The ids without copies come back; a failed one is logged where it failed.
 */
async function deleteCopies(ids: string[]): Promise<string[]> {
  const done: string[] = [];
  for (const id of ids) {
    try {
      if (!(await thumbnailFilesExist(id))) {
        await useRevisionStore.getState().purgeProjectRevisions(id);
        await deleteRecovery(id);
      }
      done.push(id);
    } catch {
      // This project stays in the trash, the others go on.
    }
  }
  return done;
}

/** How a failed DB write is handled: single-item actions log, batch actions also rethrow. */
type OnDbError = "log" | "throw";

export const useTrashStore = create<TrashState>()((set, get) => {
  const dropFromState = (ids: Iterable<string>) =>
    set((state) => removeItemsAndPreviews(state, "trashItems", ids));

  const moveItems = async (items: ProjectMeta[], onDbError: OnDbError) => {
    const deletedAt = Date.now();
    const ids = items.map((item) => item.id);
    logger.info({ count: items.length }, "[Trash] Moving items to trash");
    const moved = await idsDone(ids, moveFilesToTrash);
    const trashItems = items.map((item, i) => toTrashItem(item, deletedAt + i));
    try {
      if (moved.length < ids.length) {
        throw new Error("The files could not be moved to the trash");
      }
      set((state) => ({ trashItems: [...trashItems, ...state.trashItems] }));
      await insertTrashRows(trashItems);
      logger.info({ count: trashItems.length }, "[Trash] Move completed");
    } catch (error) {
      logger.error({ err: error }, "[Trash] Failed to move to trash");
      // Put files and state back so the gallery keeps the items.
      await idsDone(moved, restoreFilesFromTrash);
      dropFromState(ids);
      if (onDbError === "throw") {
        throw error;
      }
    }
  };

  const restoreItems = async (ids: string[], onDbError: OnDbError) => {
    const idsSet = new Set(ids);
    const wanted = get().trashItems.filter((t) => idsSet.has(t.id));
    logger.info({ count: wanted.length }, "[Trash] Restoring items");
    const restored = await idsDone(
      wanted.map((item) => item.id),
      restoreFilesFromTrash
    );
    try {
      await deleteTrashRows(restored);
      logger.info({ count: restored.length }, "[Trash] Restore completed");
    } catch (error) {
      logger.error({ err: error }, "[Trash] Failed to restore");
      if (onDbError === "throw") {
        throw error;
      }
    }
    dropFromState(restored);
    return wanted.filter((item) => restored.includes(item.id));
  };

  const deleteItems = async (ids: string[], onDbError: OnDbError) => {
    logger.info({ count: ids.length }, "[Trash] Permanently deleting items");
    // Copies first: a project that stays in the trash because of them still
    // has its own files, so it can be restored or deleted again.
    const deleted = await idsDone(await deleteCopies(ids), deleteFromTrash);
    try {
      await deleteTrashRows(deleted);
      logger.info({ count: deleted.length }, "[Trash] Permanent delete done");
    } catch (error) {
      logger.error({ err: error }, "[Trash] Failed to delete permanently");
      if (onDbError === "throw") {
        throw error;
      }
    }
    dropFromState(deleted);
    return deleted.length;
  };

  return {
    trashItems: [],
    isLoaded: false,
    previewCache: new Map(),

    moveToTrash: (item) => moveItems([item], "log"),

    moveToTrashBatch: async (items) => {
      if (items.length > 0) {
        await moveItems(items, "throw");
      }
    },

    restoreFromTrash: async (id) => {
      if (!get().trashItems.some((t) => t.id === id)) {
        return null;
      }
      const [item] = await restoreItems([id], "log");
      return item ?? null;
    },

    restoreFromTrashBatch: async (ids) =>
      ids.length === 0 ? [] : restoreItems(ids, "throw"),

    deletePermanently: (id) => deleteItems([id], "log"),

    deletePermanentlyBatch: async (ids) =>
      ids.length === 0 ? 0 : deleteItems(ids, "throw"),

    emptyTrash: () =>
      deleteItems(
        get().trashItems.map((item) => item.id),
        "log"
      ),

    cleanupExpired: async () => {
      const now = Date.now();
      const expired = get().trashItems.filter(
        (item) => now - item.deletedAt > TRASH_RETENTION_MS
      );
      if (expired.length > 0) {
        await deleteItems(
          expired.map((item) => item.id),
          "log"
        );
      }
    },

    loadFromDb: async () => {
      logger.info("[Trash] Loading from DB...");
      try {
        const database = await getDb();
        const result = await database.select<TrashItem[]>(
          `SELECT ${TRASH_COLUMNS.join(", ")} FROM trash ORDER BY deletedAt DESC`
        );
        logger.info({ count: result.length }, "[Trash] Loaded items");
        set({ trashItems: result, isLoaded: true });
        // Auto-cleanup expired items
        get().cleanupExpired();
      } catch (error) {
        logger.error({ err: error }, "[Trash] Failed to load");
        set({ isLoaded: true });
      }
    },

    loadPreviewForId: createPreviewLoader(get, set, loadTrashPreview),
  };
});

// Initialize on module load
useTrashStore.getState().loadFromDb();
