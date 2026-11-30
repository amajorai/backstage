import type { ThumbnailItem } from "@/stores/use-gallery-store";

/** Per-project actions a gallery tile hands to its hover buttons and its menus. */
export interface ThumbnailActions {
  onExportClick: (thumbnail: ThumbnailItem) => void;
  onRemoveBackground: (
    e: React.MouseEvent,
    thumbnail: ThumbnailItem
  ) => Promise<void>;
  onRename: (thumbnail: ThumbnailItem) => void;
  onDelete: (thumbnail: ThumbnailItem) => void;
  onArchive: (thumbnail: ThumbnailItem) => void;
  onAutoRename: (thumbnail: ThumbnailItem) => Promise<void>;
  onAddColorBackground: (thumbnail: ThumbnailItem) => void;
}
