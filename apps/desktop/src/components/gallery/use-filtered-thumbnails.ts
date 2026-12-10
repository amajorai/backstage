import { useEffect, useMemo } from "react";
import {
  countByFolder,
  NO_FOLDER_ID,
  queryThumbnails,
} from "@/components/gallery/thumbnail-query";
import { isSemanticSearchOn } from "@/lib/semantic-search-on";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { useGalleryStore } from "@/stores/use-gallery-store";
import { useGalleryUIStore } from "@/stores/use-gallery-ui-store";

const NO_IDS: string[] = [];

/**
 * Folder counts and the filtered, sorted project list of the gallery grid.
 * Publishes the shown ids to the gallery UI store (select all and the
 * toolbar count read them) and drops the "No folder" filter once it is empty.
 */
export function useFilteredThumbnails() {
  const thumbnails = useGalleryStore((s) => s.thumbnails);
  const sortField = useGalleryStore((s) => s.sortField);
  const sortOrder = useGalleryStore((s) => s.sortOrder);
  const searchQuery = useGalleryUIStore((s) => s.searchQuery);
  const selectedFolderId = useGalleryUIStore((s) => s.selectedFolderId);
  const semanticMode = useGalleryUIStore((s) => s.searchMode === "semantic");
  const semanticResultIds = useGalleryUIStore((s) => s.semanticResultIds);
  const semanticOn = useAppSettingsStore(isSemanticSearchOn);
  // A semantic query with no answer yet shows nothing (the gallery draws the
  // pending skeleton) rather than name matches that would then jump away.
  const semanticIds = useMemo(() => {
    if (!(semanticMode && semanticOn && searchQuery.trim())) {
      return null;
    }
    return semanticResultIds ?? NO_IDS;
  }, [semanticMode, semanticOn, searchQuery, semanticResultIds]);
  const { setSelectedFolderId, setFilteredCount, setFilteredIds } =
    useGalleryUIStore.getState();

  const folderCounts = useMemo(() => countByFolder(thumbnails), [thumbnails]);
  const noFolderCount = folderCounts[NO_FOLDER_ID] ?? 0;

  useEffect(() => {
    if (selectedFolderId === NO_FOLDER_ID && noFolderCount === 0) {
      setSelectedFolderId(null);
    }
  }, [noFolderCount, selectedFolderId, setSelectedFolderId]);

  const projects = useMemo(
    () =>
      queryThumbnails(thumbnails, {
        folderId: selectedFolderId,
        searchQuery,
        sortField,
        sortOrder,
        semanticIds,
      }),
    [
      thumbnails,
      selectedFolderId,
      searchQuery,
      sortField,
      sortOrder,
      semanticIds,
    ]
  );

  useEffect(() => {
    const ids = projects.map((t) => t.id);
    setFilteredCount(ids.length);
    setFilteredIds(ids);
  }, [projects, setFilteredCount, setFilteredIds]);

  return { thumbnails, folderCounts, noFolderCount, projects };
}
