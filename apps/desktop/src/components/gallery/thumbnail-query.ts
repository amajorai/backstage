import { filterByName } from "@/lib/name-filter";
import type {
  SortField,
  SortOrder,
  ThumbnailItem,
} from "@/stores/use-gallery-store";

/** Folder filter id of the "No folder" chip (thumbnails without a folder). */
export const NO_FOLDER_ID = "__none__";

/** Thumbnail count per folder id, with unfiled thumbnails under NO_FOLDER_ID. */
export function countByFolder(
  thumbnails: ThumbnailItem[]
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const t of thumbnails) {
    const key = t.folderId || NO_FOLDER_ID;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/** Whether a thumbnail is shown under the folder filter (null shows all). */
export function inFolderFilter(
  thumbnail: ThumbnailItem,
  folderId: string | null
): boolean {
  if (folderId === NO_FOLDER_ID) {
    return !thumbnail.folderId;
  }
  return folderId === null || thumbnail.folderId === folderId;
}

/** A thumbnail as the background, color and rename queues take it. */
export interface QueueInput {
  thumbnailId: string;
  name: string;
}

/** The selected thumbnails as queue items, in gallery order (unknown ids are skipped). */
export function selectedQueueInputs(
  thumbnails: ThumbnailItem[],
  selectedIds: ReadonlySet<string>
): QueueInput[] {
  return thumbnails
    .filter((t) => selectedIds.has(t.id))
    .map((t) => ({ thumbnailId: t.id, name: t.name }));
}

export interface GalleryQuery {
  folderId: string | null;
  searchQuery: string;
  sortField: SortField;
  sortOrder: SortOrder;
  /** Semantic search hits in ranking order; null when semantic search is not active. */
  semanticIds: string[] | null;
}

/**
 * The projects the gallery grid shows. Semantic hits keep their ranking;
 * otherwise thumbnails are name-searched and sorted by the chosen field.
 */
export function queryThumbnails(
  thumbnails: ThumbnailItem[],
  { folderId, searchQuery, sortField, sortOrder, semanticIds }: GalleryQuery
): ThumbnailItem[] {
  if (semanticIds !== null) {
    const byId = new Map(thumbnails.map((t) => [t.id, t]));
    return semanticIds
      .map((id) => byId.get(id))
      .filter(
        (t): t is ThumbnailItem =>
          t !== undefined && inFolderFilter(t, folderId)
      );
  }
  const inFolder = thumbnails.filter((t) => inFolderFilter(t, folderId));
  const direction = sortOrder === "desc" ? -1 : 1;
  return [...filterByName(inFolder, searchQuery)].sort((a, b) => {
    const cmp =
      sortField === "name"
        ? a.name.localeCompare(b.name)
        : (a[sortField] || 0) - (b[sortField] || 0);
    return cmp * direction;
  });
}
