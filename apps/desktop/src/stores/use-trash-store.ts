import { create } from "zustand";
import { getDb } from "@/lib/db";
import { logger } from "@/lib/logger";
import { executeForIdChunks, insertRows } from "@/lib/sql-batch";
import {
  deleteFromTrash,
  loadTrashPreview,
  moveFilesToTrash,
  restoreFilesFromTrash,
} from "@/lib/thumbnail-storage";
import {
  createPreviewLoader,
  type PreviewCache,
  removeItemsAndPreviews,
} from "@/stores/preview-cache";
import type { ProjectMeta } from "@/stores/project-meta";

export interface TrashItem {
  id: string;
  name: string;
  deletedAt: number;
  originalCreatedAt: number;
  originalUpdatedAt: number;
  canvasWidth?: number;
  canvasHeight?: number;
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
  deletePermanently: (id: string) => Promise<void>;
  deletePermanentlyBatch: (ids: string[]) => Promise<void>;
  emptyTrash: () => Promise<void>;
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

/** How a failed DB write is handled: single-item actions log, batch actions also rethrow. */
type OnDbError = "log" | "throw";

export const useTrashStore = create<TrashState>()((set, get) => {
  const dropFromState = (ids: Iterable<string>) =>
    set((state) => removeItemsAndPreviews(state, "trashItems", ids));

  const moveItems = async (items: ProjectMeta[], onDbError: OnDbError) => {
    const deletedAt = Date.now();
    logger.info({ count: items.length }, "[Trash] Moving items to trash");
    await Promise.all(items.map((item) => moveFilesToTrash(item.id)));
    const trashItems = items.map((item, i) => toTrashItem(item, deletedAt + i));
    set((state) => ({ trashItems: [...trashItems, ...state.trashItems] }));
    try {
      await insertTrashRows(trashItems);
      logger.info({ count: trashItems.length }, "[Trash] Move completed");
    } catch (error) {
      logger.error({ err: error }, "[Trash] Failed to move to trash");
      if (onDbError === "log") return;
      // Put files and state back so the gallery keeps the items.
      await Promise.all(items.map((item) => restoreFilesFromTrash(item.id)));
      dropFromState(items.map((item) => item.id));
      throw error;
    }
  };

  const restoreItems = async (ids: string[], onDbError: OnDbError) => {
    const idsSet = new Set(ids);
    const items = get().trashItems.filter((t) => idsSet.has(t.id));
    logger.info({ count: items.length }, "[Trash] Restoring items");
    await Promise.all(items.map((item) => restoreFilesFromTrash(item.id)));
    dropFromState(ids);
    try {
      await deleteTrashRows(ids);
      logger.info({ count: items.length }, "[Trash] Restore completed");
    } catch (error) {
      logger.error({ err: error }, "[Trash] Failed to restore");
      if (onDbError === "throw") throw error;
    }
    return items;
  };

  const deleteItems = async (ids: string[], onDbError: OnDbError) => {
    logger.info({ count: ids.length }, "[Trash] Permanently deleting items");
    await Promise.all(ids.map((id) => deleteFromTrash(id)));
    dropFromState(ids);
    try {
      await deleteTrashRows(ids);
      logger.info({ count: ids.length }, "[Trash] Permanent delete completed");
    } catch (error) {
      logger.error({ err: error }, "[Trash] Failed to delete permanently");
      if (onDbError === "throw") throw error;
    }
  };

  return {
    trashItems: [],
    isLoaded: false,
    previewCache: new Map(),

    moveToTrash: (item) => moveItems([item], "log"),

    moveToTrashBatch: async (items) => {
      if (items.length > 0) await moveItems(items, "throw");
    },

    restoreFromTrash: async (id) => {
      if (!get().trashItems.some((t) => t.id === id)) return null;
      const [item] = await restoreItems([id], "log");
      return item ?? null;
    },

    restoreFromTrashBatch: async (ids) =>
      ids.length === 0 ? [] : restoreItems(ids, "throw"),

    deletePermanently: (id) => deleteItems([id], "log"),

    deletePermanentlyBatch: async (ids) => {
      if (ids.length > 0) await deleteItems(ids, "throw");
    },

    emptyTrash: async () => {
      const items = get().trashItems;
      logger.info({ count: items.length }, "[Trash] Emptying trash items");
      for (const item of items) {
        await deleteFromTrash(item.id);
      }
      set({ trashItems: [], previewCache: new Map() });
      try {
        const database = await getDb();
        await database.execute("DELETE FROM trash");
        logger.info("[Trash] Trash emptied");
      } catch (error) {
        logger.error({ err: error }, "[Trash] Failed to empty trash");
      }
    },

    cleanupExpired: async () => {
      const now = Date.now();
      const expiredItems = get().trashItems.filter(
        (item) => now - item.deletedAt > TRASH_RETENTION_MS
      );
      if (expiredItems.length === 0) return;
      logger.info(
        { count: expiredItems.length },
        "[Trash] Cleaning up expired items"
      );
      for (const item of expiredItems) {
        await deleteFromTrash(item.id);
      }
      dropFromState(expiredItems.map((item) => item.id));
      try {
        const database = await getDb();
        await database.execute("DELETE FROM trash WHERE deletedAt < $1", [
          now - TRASH_RETENTION_MS,
        ]);
        logger.info("[Trash] Cleanup completed");
      } catch (error) {
        logger.error({ err: error }, "[Trash] Failed to cleanup expired");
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
