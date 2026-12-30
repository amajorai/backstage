import { create } from "zustand";
import { getDb } from "@/lib/db";
import { logger } from "@/lib/logger";
import {
  loadFullImage,
  loadLayerData,
  loadPreview,
  regeneratePreviewFromFull,
} from "@/lib/thumbnail-storage";
import type { Layer as EditorLayer, Page } from "@/stores/editor-store/types";
import { createCreateActions } from "@/stores/gallery-store/create-actions";
import { createTransferActions } from "@/stores/gallery-store/transfer-actions";
import type { GalleryState, ThumbnailItem } from "@/stores/gallery-store/types";
import { createUpdateActions } from "@/stores/gallery-store/update-actions";
import { createPreviewLoader, withPreview } from "@/stores/preview-cache";

// The store's public types; most callers import them from here.
export type {
  Layer,
  SortField,
  SortOrder,
  ThumbnailItem,
} from "@/stores/gallery-store/types";

export const useGalleryStore = create<GalleryState>()((set, get) => ({
  thumbnails: [],
  isLoaded: false,
  dbError: null,
  sortField: "updatedAt",
  sortOrder: "desc",
  previewCache: new Map(),

  setSortField: (field) => set({ sortField: field }),
  setSortOrder: (order) => set({ sortOrder: order }),

  ...createCreateActions(set, get),
  ...createUpdateActions(set, get),
  ...createTransferActions(set, get),

  loadFromDb: async () => {
    logger.info("[Gallery] Loading thumbnails from DB...");
    try {
      const database = await getDb();
      // Only load metadata - NO image data! Exclude archived items.
      // A folder that is gone counts as none: deleting one can be cut off.
      const result = await database.select<ThumbnailItem[]>(
        "SELECT id, name, createdAt, updatedAt, canvasWidth, canvasHeight, (SELECT f.id FROM folders f WHERE f.id = folderId) AS folderId FROM thumbnails WHERE archivedAt IS NULL ORDER BY updatedAt DESC"
      );
      logger.info(
        { count: result.length },
        "[Gallery] Loaded thumbnails (metadata only)"
      );
      set({ thumbnails: result, isLoaded: true, dbError: null });
    } catch (error) {
      logger.error({ err: error }, "[Gallery] Failed to load");
      set({ isLoaded: true, dbError: String(error) });
    }
  },

  // Lazy loading methods
  loadPreviewForId: createPreviewLoader(get, set, loadPreview),
  loadFullImageForId: (id) => loadFullImage(id),
  loadLayerDataForId: async (id) =>
    (await loadLayerData(id)) as EditorLayer[] | Page[] | null,
}));

async function migratePreviewsToV2() {
  if (localStorage.getItem("previewMigrationV3") === "1") {
    return;
  }
  const { thumbnails } = useGalleryStore.getState();
  for (const thumb of thumbnails) {
    const newUrl = await regeneratePreviewFromFull(thumb.id);
    if (newUrl) {
      useGalleryStore.setState((s) => ({
        previewCache: withPreview(s.previewCache, thumb.id, newUrl),
      }));
    }
  }
  localStorage.setItem("previewMigrationV3", "1");
}

/** The gallery's start up: load the list, then rebuild previews made before V3. */
export async function startGallery(): Promise<void> {
  await useGalleryStore.getState().loadFromDb();
  await migratePreviewsToV2();
}

// Initialize on module load
startGallery();
