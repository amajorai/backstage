import { logger } from "@/lib/logger";
import { removeItemsAndPreviews } from "@/stores/preview-cache";
import { toProjectMeta } from "@/stores/project-meta";
import { useTrashStore } from "@/stores/use-trash-store";
import { scheduleRemoveEmbeddings } from "./embedding-sync";
import {
  deleteThumbnailRows,
  insertThumbnailRows,
  writeOrRecordError,
} from "./thumbnail-db";
import type {
  GalleryGet,
  GallerySet,
  GalleryState,
  ThumbnailItem,
} from "./types";

// Single-item actions keep the other store's single-item call (which logs
// failures) and batch actions its batch call (which throws on failure).
type Mode = "single" | "batch";

/** Moving projects between the gallery and the trash or the archive. */
export function createTransferActions(
  set: GallerySet,
  get: GalleryGet
): Pick<
  GalleryState,
  | "deleteThumbnail"
  | "deleteThumbnailsBatch"
  | "restoreThumbnail"
  | "archiveThumbnail"
  | "archiveThumbnailsBatch"
  | "restoreFromArchive"
> {
  const pick = (ids: string[]) => {
    const idsSet = new Set(ids);
    return get().thumbnails.filter((t) => idsSet.has(t.id));
  };
  const dropFromState = (ids: string[]) =>
    set((state) => removeItemsAndPreviews(state, "thumbnails", ids));
  const prepend = (item: ThumbnailItem) =>
    set((state) => ({ thumbnails: [item, ...state.thumbnails] }));

  const moveToTrash = async (ids: string[], mode: Mode) => {
    const metas = pick(ids).map(toProjectMeta);
    logger.info(
      { count: metas.length },
      "[Gallery] Moving thumbnails to trash"
    );
    const trash = useTrashStore.getState();
    await (mode === "single"
      ? trash.moveToTrash(metas[0])
      : trash.moveToTrashBatch(metas));
    dropFromState(ids);
    const saved = await writeOrRecordError(
      set,
      "[Gallery] Failed to delete",
      (db) => deleteThumbnailRows(db, ids),
      { transaction: mode === "batch" }
    );
    if (saved) scheduleRemoveEmbeddings(ids);
  };

  const archive = async (ids: string[], mode: Mode) => {
    const metas = pick(ids).map(toProjectMeta);
    dropFromState(ids);
    const { useArchiveStore } = await import("@/stores/use-archive-store");
    const store = useArchiveStore.getState();
    await (mode === "single"
      ? store.archiveItem(metas[0])
      : store.archiveItemsBatch(metas));
  };

  return {
    deleteThumbnail: async (id) => {
      if (pick([id]).length > 0) await moveToTrash([id], "single");
    },

    deleteThumbnailsBatch: async (ids) => {
      if (ids.length > 0) await moveToTrash(ids, "batch");
    },

    restoreThumbnail: async (trashItem) => {
      logger.info(
        { itemName: trashItem.name },
        "[Gallery] Restoring from trash"
      );
      const item = toProjectMeta({
        ...trashItem,
        createdAt: trashItem.originalCreatedAt,
        updatedAt: trashItem.originalUpdatedAt,
      });
      prepend(item);
      await writeOrRecordError(
        set,
        "[Gallery] Failed to restore thumbnail",
        (db) => insertThumbnailRows(db, [item])
      );
    },

    archiveThumbnail: async (id) => {
      if (pick([id]).length > 0) await archive([id], "single");
    },

    archiveThumbnailsBatch: async (ids) => {
      if (ids.length > 0) await archive(ids, "batch");
    },

    restoreFromArchive: async (archiveItem) => {
      logger.info(
        { itemName: archiveItem.name },
        "[Gallery] Restoring from archive"
      );
      prepend(toProjectMeta(archiveItem));
    },
  };
}
