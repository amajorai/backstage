import { logger } from "@/lib/logger";
import { removeItemsAndPreviews } from "@/stores/preview-cache";
import { toProjectMeta } from "@/stores/project-meta";
import { useTrashStore } from "@/stores/use-trash-store";
import { scheduleRemoveEmbeddings } from "./embedding-sync";
import {
  deleteThumbnailRows,
  insertThumbnailRows,
  readFolderId,
  writeOrRecordError,
} from "./thumbnail-db";
import type {
  GalleryGet,
  GallerySet,
  GalleryState,
  ThumbnailItem,
} from "./types";

// Both modes use the other store's batch call, which puts everything back and
// throws when its write fails. The gallery drops the projects only after that
// write succeeded, so a failure never loses them from both lists. Single-item
// actions then log the failure, batch actions rethrow it.
type Mode = "single" | "batch";

const settle = async (
  mode: Mode,
  message: string,
  write: () => Promise<void>
) => {
  try {
    await write();
    return true;
  } catch (error) {
    if (mode === "batch") {
      throw error;
    }
    logger.error({ err: error }, message);
    return false;
  }
};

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
    const moved = await settle(mode, "[Gallery] Failed to move to trash", () =>
      useTrashStore.getState().moveToTrashBatch(metas)
    );
    if (!moved) {
      return false;
    }
    dropFromState(ids);
    const saved = await writeOrRecordError(
      set,
      "[Gallery] Failed to delete",
      (db) => deleteThumbnailRows(db, ids)
    );
    if (saved) {
      scheduleRemoveEmbeddings(ids);
    }
    return true;
  };

  const archive = async (ids: string[], mode: Mode) => {
    const metas = pick(ids).map(toProjectMeta);
    const { useArchiveStore } = await import("@/stores/use-archive-store");
    const archived = await settle(mode, "[Gallery] Failed to archive", () =>
      useArchiveStore.getState().archiveItemsBatch(metas)
    );
    if (archived) {
      dropFromState(ids);
    }
    return archived;
  };

  return {
    deleteThumbnail: async (id) =>
      pick([id]).length === 0 || (await moveToTrash([id], "single")),

    deleteThumbnailsBatch: async (ids) => {
      if (ids.length > 0) {
        await moveToTrash(ids, "batch");
      }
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

    archiveThumbnail: async (id) =>
      pick([id]).length === 0 || (await archive([id], "single")),

    archiveThumbnailsBatch: async (ids) => {
      if (ids.length > 0) {
        await archive(ids, "batch");
      }
    },

    restoreFromArchive: async (archiveItem) => {
      logger.info(
        { itemName: archiveItem.name },
        "[Gallery] Restoring from archive"
      );
      // An archived project stays in its folder, which only its row knows
      const folderId = await readFolderId(archiveItem.id);
      prepend({ ...toProjectMeta(archiveItem), folderId });
    },
  };
}
