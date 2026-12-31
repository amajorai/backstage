import { logger } from "@/lib/logger";
import {
  deleteThumbnailFiles,
  loadFullImage,
  readLayerFile,
  saveLayerData,
  saveThumbnail,
} from "@/lib/thumbnail-storage";
import { scheduleEmbedIfEnabled } from "./embedding-sync";
import { insertThumbnailRows, writeOrRecordError } from "./thumbnail-db";
import type {
  GalleryGet,
  GallerySet,
  GalleryState,
  ThumbnailItem,
} from "./types";

type WithPreview = ThumbnailItem & { previewUrl: string };

/**
 * Copies a project's image and layer files under a new id. Null when the
 * project cannot be read: a copy without its layers would look whole but be
 * one flat picture.
 */
async function copyProjectFiles(
  original: ThumbnailItem,
  name: string,
  createdAt: number
): Promise<WithPreview | null> {
  const fullImage = await loadFullImage(original.id);
  if (!fullImage) {
    logger.error("[Gallery] Failed to load original image for duplication");
    return null;
  }
  const id = crypto.randomUUID();
  try {
    const file = await readLayerFile(original.id);
    const { previewUrl } = await saveThumbnail(id, fullImage);
    if (file) {
      await saveLayerData(id, file.layers, { userGuides: file.userGuides });
    }
    return {
      id,
      name,
      createdAt,
      updatedAt: createdAt,
      canvasWidth: original.canvasWidth,
      canvasHeight: original.canvasHeight,
      folderId: original.folderId,
      previewUrl,
    };
  } catch (error) {
    logger.error({ err: error }, "[Gallery] Failed to copy a project");
    await deleteThumbnailFiles(id);
    return null;
  }
}

/** Adding new projects to the gallery: imported images and duplicates. */
export function createCreateActions(
  set: GallerySet,
  get: GalleryGet
): Pick<
  GalleryState,
  "addThumbnail" | "duplicateThumbnail" | "duplicateThumbnailsBatch"
> {
  const prepend = (items: WithPreview[]) =>
    set((state) => ({
      thumbnails: [...items, ...state.thumbnails],
      previewCache: new Map([
        ...state.previewCache,
        ...items.map((item) => [item.id, item.previewUrl] as const),
      ]),
    }));

  const duplicate = async (
    originals: ThumbnailItem[],
    copyName: (name: string) => string
  ) => {
    logger.info({ count: originals.length }, "[Gallery] Duplicating");
    const now = Date.now();
    const copies = (
      await Promise.all(
        originals.map((original, i) =>
          copyProjectFiles(original, copyName(original.name), now + i)
        )
      )
    ).filter((item): item is WithPreview => item !== null);
    if (copies.length === 0) {
      return 0;
    }
    prepend(copies);
    const saved = await writeOrRecordError(
      set,
      "[Gallery] Failed to duplicate",
      (db) => insertThumbnailRows(db, copies)
    );
    if (saved) {
      logger.info({ count: copies.length }, "[Gallery] Duplicates saved");
    }
    return copies.length;
  };

  return {
    addThumbnail: async (dataUrl, name) => {
      const now = Date.now();
      const id = crypto.randomUUID();
      const itemName = name || `Thumbnail ${get().thumbnails.length + 1}`;
      logger.info({ itemName }, "[Gallery] Adding thumbnail");
      // Save image files (full + preview)
      const { previewUrl } = await saveThumbnail(id, dataUrl);
      // Include preview for immediate display
      const item = {
        id,
        name: itemName,
        createdAt: now,
        updatedAt: now,
        previewUrl,
      };
      prepend([item]);
      const saved = await writeOrRecordError(
        set,
        "[Gallery] Failed to save thumbnail",
        (db) => insertThumbnailRows(db, [item])
      );
      if (saved) {
        logger.info({ thumbnailId: id }, "[Gallery] Thumbnail saved");
        scheduleEmbedIfEnabled(id);
      }
      return id;
    },

    duplicateThumbnail: async (id) => {
      const original = get().thumbnails.find((t) => t.id === id);
      return original ? await duplicate([original], (n) => `${n} Copy`) : 0;
    },

    duplicateThumbnailsBatch: async (ids) => {
      const { thumbnails } = get();
      const originals = ids
        .map((id) => thumbnails.find((t) => t.id === id))
        .filter((t): t is ThumbnailItem => t !== undefined);
      return originals.length > 0
        ? await duplicate(originals, (n) => `${n} (Copy)`)
        : 0;
    },
  };
}
