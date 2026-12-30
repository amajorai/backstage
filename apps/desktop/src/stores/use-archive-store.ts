import { create } from "zustand";
import { getDb } from "@/lib/db";
import { logger } from "@/lib/logger";
import { executeForIdChunks } from "@/lib/sql-batch";
import { loadPreview } from "@/lib/thumbnail-storage";
import {
  createPreviewLoader,
  type PreviewCache,
  removeItemsAndPreviews,
} from "@/stores/preview-cache";
import type { ProjectMeta } from "@/stores/project-meta";

export interface ArchiveItem extends ProjectMeta {
  archivedAt: number;
  archiveFolderId?: string | null;
  // Lazy loaded
  previewUrl?: string;
}

export interface ArchiveFolder {
  id: string;
  name: string;
  createdAt: number;
  sortOrder: number;
  color: string | null;
}

type ArchiveInput = Omit<ArchiveItem, "archivedAt" | "previewUrl">;

interface ArchiveState {
  archiveItems: ArchiveItem[];
  archiveFolders: ArchiveFolder[];
  isLoaded: boolean;
  previewCache: PreviewCache;

  loadFromDb: () => Promise<void>;

  archiveItem: (item: ArchiveInput) => Promise<void>;
  archiveItemsBatch: (items: ArchiveInput[]) => Promise<void>;
  unarchiveItem: (id: string) => Promise<ArchiveItem | null>;
  unarchiveItemsBatch: (ids: string[]) => Promise<ArchiveItem[]>;
  unarchiveAll: () => Promise<ArchiveItem[]>;

  createArchiveFolder: (
    name: string,
    color?: string | null
  ) => Promise<ArchiveFolder>;
  renameArchiveFolder: (id: string, name: string) => Promise<void>;
  deleteArchiveFolder: (id: string) => Promise<void>;
  updateArchiveFolderColor: (id: string, color: string | null) => Promise<void>;
  moveItemToArchiveFolder: (
    itemId: string,
    folderId: string | null
  ) => Promise<void>;
  moveItemsBatchToArchiveFolder: (
    ids: string[],
    folderId: string | null
  ) => Promise<void>;

  loadPreviewForId: (id: string) => Promise<string | null>;
}

/** How a failed DB write is handled: single-item actions log, batch actions also rethrow. */
type OnDbError = "log" | "throw";

async function unarchiveRows(ids: string[]): Promise<void> {
  const db = await getDb();
  await executeForIdChunks(
    db,
    ids,
    (list) =>
      `UPDATE thumbnails SET archivedAt = NULL, archiveFolderId = NULL WHERE id IN (${list})`
  );
}

async function setArchiveFolderRows(
  ids: string[],
  folderId: string | null
): Promise<void> {
  const db = await getDb();
  await executeForIdChunks(
    db,
    ids,
    (list) =>
      `UPDATE thumbnails SET archiveFolderId = $1 WHERE id IN (${list})`,
    [folderId]
  );
}

/**
 * One statement, so a failure archives none of them. Not a transaction: the
 * SQL plugin runs each statement on any of its connections.
 */
async function archiveRows(items: ArchiveItem[]): Promise<void> {
  const db = await getDb();
  const values = items.map(({ id, archivedAt, archiveFolderId }) => ({
    id,
    archivedAt,
    archiveFolderId,
  }));
  await db.execute(
    `UPDATE thumbnails SET archivedAt = json_extract(item.value, '$.archivedAt'),
       archiveFolderId = json_extract(item.value, '$.archiveFolderId')
     FROM json_each($1) AS item
     WHERE thumbnails.id = json_extract(item.value, '$.id')`,
    [JSON.stringify(values)]
  );
}

/** The list being read; what it finds replaces the list in the store. */
let loading: Promise<void> = Promise.resolve();

export const useArchiveStore = create<ArchiveState>()((set, get) => {
  const archiveItems = async (inputs: ArchiveInput[], onDbError: OnDbError) => {
    // The first archive action starts this store: a list read before the
    // projects were archived would take them out of the page again.
    await loading;
    const archivedAt = Date.now();
    logger.info({ count: inputs.length }, "[Archive] Archiving items");
    const items: ArchiveItem[] = inputs.map((item, i) => ({
      id: item.id,
      name: item.name,
      archivedAt: archivedAt + i,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      canvasWidth: item.canvasWidth,
      canvasHeight: item.canvasHeight,
      archiveFolderId: item.archiveFolderId ?? null,
    }));
    set((state) => ({ archiveItems: [...items, ...state.archiveItems] }));
    try {
      await archiveRows(items);
      logger.info({ count: items.length }, "[Archive] Archive completed");
    } catch (error) {
      logger.error({ err: error }, "[Archive] Failed to archive");
      if (onDbError === "log") {
        return;
      }
      const ids = new Set(inputs.map((i) => i.id));
      set((state) => ({
        archiveItems: state.archiveItems.filter((a) => !ids.has(a.id)),
      }));
      throw error;
    }
  };

  const unarchiveItems = async (ids: string[], onDbError: OnDbError) => {
    const idsSet = new Set(ids);
    const items = get().archiveItems.filter((a) => idsSet.has(a.id));
    logger.info({ count: items.length }, "[Archive] Unarchiving items");
    set((state) => removeItemsAndPreviews(state, "archiveItems", ids));
    try {
      await unarchiveRows(ids);
      logger.info({ count: items.length }, "[Archive] Unarchive completed");
    } catch (error) {
      logger.error({ err: error }, "[Archive] Failed to unarchive");
      if (onDbError === "throw") {
        throw error;
      }
    }
    return items;
  };

  const moveToFolder = async (ids: string[], folderId: string | null) => {
    const idsSet = new Set(ids);
    set((s) => ({
      archiveItems: s.archiveItems.map((a) =>
        idsSet.has(a.id) ? { ...a, archiveFolderId: folderId } : a
      ),
    }));
    try {
      await setArchiveFolderRows(ids, folderId);
      logger.info({ count: ids.length, folderId }, "[Archive] Moved to folder");
    } catch (error) {
      logger.error({ err: error }, "[Archive] Failed to move to folder");
    }
  };

  const updateFolder = async (
    id: string,
    patch: Partial<Pick<ArchiveFolder, "name" | "color">>
  ) => {
    set((s) => ({
      archiveFolders: s.archiveFolders.map((f) =>
        f.id === id ? { ...f, ...patch } : f
      ),
    }));
    const [column, value] = Object.entries(patch)[0];
    try {
      const db = await getDb();
      await db.execute(
        `UPDATE archive_folders SET ${column} = $1 WHERE id = $2`,
        [value, id]
      );
      logger.info({ id, ...patch }, "[Archive] Folder updated");
    } catch (error) {
      logger.error({ err: error }, "[Archive] Failed to update folder");
    }
  };

  const readList = async () => {
    logger.info("[Archive] Loading from DB...");
    try {
      const database = await getDb();
      // A folder that is gone counts as none, see deleteArchiveFolder
      const items = await database.select<ArchiveItem[]>(
        "SELECT id, name, archivedAt, createdAt, updatedAt, canvasWidth, canvasHeight, (SELECT f.id FROM archive_folders f WHERE f.id = archiveFolderId) AS archiveFolderId FROM thumbnails WHERE archivedAt IS NOT NULL ORDER BY archivedAt DESC"
      );
      const folders = await database.select<ArchiveFolder[]>(
        "SELECT id, name, createdAt, sortOrder, color FROM archive_folders ORDER BY sortOrder ASC, createdAt ASC"
      );
      logger.info(
        { itemCount: items.length, folderCount: folders.length },
        "[Archive] Loaded"
      );
      set({ archiveItems: items, archiveFolders: folders, isLoaded: true });
    } catch (error) {
      logger.error({ err: error }, "[Archive] Failed to load");
      set({ isLoaded: true });
    }
  };

  return {
    archiveItems: [],
    archiveFolders: [],
    isLoaded: false,
    previewCache: new Map(),

    loadFromDb: () => {
      loading = readList();
      return loading;
    },

    archiveItem: (item) => archiveItems([item], "log"),

    archiveItemsBatch: async (items) => {
      if (items.length > 0) {
        await archiveItems(items, "throw");
      }
    },

    unarchiveItem: async (id) => {
      if (!get().archiveItems.some((a) => a.id === id)) {
        return null;
      }
      const [item] = await unarchiveItems([id], "log");
      return item ?? null;
    },

    unarchiveItemsBatch: async (ids) =>
      ids.length === 0 ? [] : unarchiveItems(ids, "throw"),

    unarchiveAll: () =>
      get().unarchiveItemsBatch(get().archiveItems.map((a) => a.id)),

    createArchiveFolder: async (name, color = null) => {
      const id = crypto.randomUUID();
      const createdAt = Date.now();
      const sortOrder = get().archiveFolders.length;
      const folder: ArchiveFolder = { id, name, createdAt, sortOrder, color };
      set((s) => ({ archiveFolders: [...s.archiveFolders, folder] }));
      try {
        const db = await getDb();
        await db.execute(
          "INSERT INTO archive_folders (id, name, createdAt, sortOrder, color) VALUES ($1, $2, $3, $4, $5)",
          [id, name, createdAt, sortOrder, color]
        );
        logger.info({ id, name }, "[Archive] Folder created");
      } catch (error) {
        logger.error({ err: error }, "[Archive] Failed to create folder");
        set((s) => ({
          archiveFolders: s.archiveFolders.filter((f) => f.id !== id),
        }));
      }
      return folder;
    },

    renameArchiveFolder: (id, name) => updateFolder(id, { name }),

    deleteArchiveFolder: async (id) => {
      const { archiveFolders, archiveItems: items } = get();
      const inside = new Set(
        items.filter((a) => a.archiveFolderId === id).map((a) => a.id)
      );
      set((s) => ({
        archiveFolders: s.archiveFolders.filter((f) => f.id !== id),
        archiveItems: s.archiveItems.map((a) =>
          a.archiveFolderId === id ? { ...a, archiveFolderId: null } : a
        ),
      }));
      try {
        const db = await getDb();
        // The folder first: when that fails nothing has changed
        await db.execute("DELETE FROM archive_folders WHERE id = $1", [id]);
        logger.info({ id }, "[Archive] Folder deleted");
      } catch (error) {
        logger.error({ err: error }, "[Archive] Failed to delete folder");
        set((s) => ({
          archiveFolders,
          archiveItems: s.archiveItems.map((a) =>
            inside.has(a.id) ? { ...a, archiveFolderId: id } : a
          ),
        }));
        return;
      }
      try {
        const db = await getDb();
        await db.execute(
          "UPDATE thumbnails SET archiveFolderId = NULL WHERE archiveFolderId = $1",
          [id]
        );
      } catch (error) {
        // Harmless: loading takes a folder that is gone for none
        logger.error({ err: error }, "[Archive] Failed to empty the folder");
      }
    },

    updateArchiveFolderColor: (id, color) => updateFolder(id, { color }),

    moveItemToArchiveFolder: (itemId, folderId) =>
      moveToFolder([itemId], folderId),

    moveItemsBatchToArchiveFolder: async (ids, folderId) => {
      if (ids.length > 0) {
        await moveToFolder(ids, folderId);
      }
    },

    loadPreviewForId: createPreviewLoader(get, set, loadPreview),
  };
});

useArchiveStore.getState().loadFromDb();
