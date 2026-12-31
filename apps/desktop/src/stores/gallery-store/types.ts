import type { StoreApi } from "zustand";
import type {
  Layer as EditorLayer,
  Guides,
  Page,
} from "@/stores/editor-store/types";
import type { PreviewCache } from "@/stores/preview-cache";
import type { ProjectMeta } from "@/stores/project-meta";

// ThumbnailItem no longer stores dataUrl - images are loaded on demand
export interface ThumbnailItem extends ProjectMeta {
  folderId?: string | null;
  // Lazy loaded fields (not in DB)
  previewUrl?: string;
}

// Layer type for projects
export interface Layer {
  id: string;
  name: string;
  dataUrl: string;
  visible: boolean;
  opacity: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  locked: boolean;
  flipX: boolean;
  flipY: boolean;
  filters?: {
    brightness: number;
    contrast: number;
    saturation: number;
  };
}

export type SortField = "updatedAt" | "createdAt" | "name";
export type SortOrder = "desc" | "asc";

/** A trash record as the gallery needs it to put the project back. */
export interface TrashedProject {
  id: string;
  name: string;
  originalCreatedAt: number;
  originalUpdatedAt: number;
  canvasWidth?: number;
  canvasHeight?: number;
}

export interface GalleryState {
  thumbnails: ThumbnailItem[];
  isLoaded: boolean;
  dbError: string | null;
  sortField: SortField;
  sortOrder: SortOrder;
  previewCache: PreviewCache;

  // Actions
  setSortField: (field: SortField) => void;
  setSortOrder: (order: SortOrder) => void;
  addThumbnail: (dataUrl: string, name?: string) => Promise<string>;
  /** Both answer how many copies were made; a damaged project gets none. */
  duplicateThumbnail: (id: string) => Promise<number>;
  duplicateThumbnailsBatch: (ids: string[]) => Promise<number>;
  deleteThumbnailsBatch: (ids: string[]) => Promise<void>;
  saveProject: (
    id: string | null,
    name: string,
    previewDataUrl: string,
    layers: Layer[],
    canvasWidth: number,
    canvasHeight: number,
    options?: { pages?: unknown[]; userGuides?: Guides }
  ) => Promise<string>;
  updateThumbnailName: (id: string, name: string) => Promise<void>;
  updateThumbnail: (id: string, dataUrl: string) => Promise<void>;
  setThumbnailFolder: (id: string, folderId: string | null) => Promise<void>;
  /** Takes the projects of a deleted folder out of it; the database already did. */
  leaveDeletedFolder: (folderId: string) => void;
  /** False when the project could not be moved and is still there. */
  deleteThumbnail: (id: string) => Promise<boolean>;
  restoreThumbnail: (trashItem: TrashedProject) => Promise<void>;
  /** False when the project could not be archived and is still there. */
  archiveThumbnail: (id: string) => Promise<boolean>;
  archiveThumbnailsBatch: (ids: string[]) => Promise<void>;
  restoreFromArchive: (archiveItem: ProjectMeta) => Promise<void>;
  loadFromDb: () => Promise<void>;

  // Lazy loading
  loadPreviewForId: (id: string) => Promise<string | null>;
  loadFullImageForId: (id: string) => Promise<string | null>;
  loadLayerDataForId: (id: string) => Promise<EditorLayer[] | Page[] | null>;
}

export type GallerySet = StoreApi<GalleryState>["setState"];
export type GalleryGet = StoreApi<GalleryState>["getState"];
