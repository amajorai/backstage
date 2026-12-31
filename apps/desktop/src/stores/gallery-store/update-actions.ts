import { logger } from "@/lib/logger";
import { saveLayerData, saveThumbnail } from "@/lib/thumbnail-storage";
import { withPreview } from "@/stores/preview-cache";
import { scheduleEmbedIfEnabled } from "./embedding-sync";
import { insertThumbnailRows, writeOrRecordError } from "./thumbnail-db";
import type {
  GalleryGet,
  GallerySet,
  GalleryState,
  ThumbnailItem,
} from "./types";

/** Saving and editing existing projects: content, name and folder. */
export function createUpdateActions(
  set: GallerySet,
  get: GalleryGet
): Pick<
  GalleryState,
  | "saveProject"
  | "updateThumbnailName"
  | "updateThumbnail"
  | "setThumbnailFolder"
  | "leaveDeletedFolder"
> {
  /** Merges `patch` into one thumbnail and, when given, its new preview into the cache. */
  const patchThumbnail = (id: string, patch: Partial<ThumbnailItem>) =>
    set((state) => ({
      thumbnails: state.thumbnails.map((t) =>
        t.id === id ? { ...t, ...patch } : t
      ),
      ...(patch.previewUrl
        ? {
            previewCache: withPreview(state.previewCache, id, patch.previewUrl),
          }
        : {}),
    }));

  /** Runs `UPDATE thumbnails SET <assignments> WHERE id = $n` with `values` then the id. */
  const updateRow = (
    id: string,
    assignments: string,
    values: unknown[],
    failMessage: string
  ) =>
    writeOrRecordError(set, failMessage, async (db) => {
      await db.execute(
        `UPDATE thumbnails SET ${assignments} WHERE id = $${values.length + 1}`,
        [...values, id]
      );
    });

  return {
    saveProject: async (
      id,
      name,
      previewDataUrl,
      layers,
      canvasWidth,
      canvasHeight,
      options
    ) => {
      const projectId = id || crypto.randomUUID();
      const now = Date.now();
      logger.info(
        { name, layerCount: layers.length },
        "[Gallery] Saving project"
      );
      const { previewUrl } = await saveThumbnail(projectId, previewDataUrl);
      await saveLayerData(projectId, options?.pages || layers, {
        savedAt: now,
        userGuides: options?.userGuides,
      });

      const fields = { name, canvasWidth, canvasHeight, updatedAt: now };
      let saved: boolean;
      if (get().thumbnails.some((t) => t.id === projectId)) {
        patchThumbnail(projectId, { ...fields, previewUrl });
        saved = await updateRow(
          projectId,
          "name = $1, canvasWidth = $2, canvasHeight = $3, updatedAt = $4",
          [name, canvasWidth, canvasHeight, now],
          "[Gallery] Failed to update project"
        );
      } else {
        const item = { id: projectId, createdAt: now, ...fields, previewUrl };
        set((state) => ({
          thumbnails: [item, ...state.thumbnails],
          previewCache: withPreview(state.previewCache, projectId, previewUrl),
        }));
        saved = await writeOrRecordError(
          set,
          "[Gallery] Failed to save project",
          (db) => insertThumbnailRows(db, [item])
        );
      }
      if (saved) {
        logger.info({ projectId }, "[Gallery] Project saved");
        scheduleEmbedIfEnabled(projectId);
      }
      return projectId;
    },

    updateThumbnailName: async (id, name) => {
      const now = Date.now();
      patchThumbnail(id, { name, updatedAt: now });
      await updateRow(
        id,
        "name = $1, updatedAt = $2",
        [name, now],
        "[Gallery] Failed to update name"
      );
    },

    updateThumbnail: async (id, dataUrl) => {
      const now = Date.now();
      const { previewUrl } = await saveThumbnail(id, dataUrl);
      patchThumbnail(id, { updatedAt: now, previewUrl });
      await updateRow(
        id,
        "updatedAt = $1",
        [now],
        "[Gallery] Failed to update thumbnail"
      );
    },

    setThumbnailFolder: async (id, folderId) => {
      const now = Date.now();
      patchThumbnail(id, { folderId, updatedAt: now });
      await updateRow(
        id,
        "folderId = $1, updatedAt = $2",
        [folderId, now],
        "[Gallery] Failed to update folder"
      );
    },

    leaveDeletedFolder: (folderId) =>
      set((state) => ({
        thumbnails: state.thumbnails.map((t) =>
          t.folderId === folderId ? { ...t, folderId: null } : t
        ),
      })),
  };
}
