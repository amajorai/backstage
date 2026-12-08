import { GalleryFolderChip } from "@/components/gallery/GalleryFolderChip";
import { NO_FOLDER_ID } from "@/components/gallery/thumbnail-query";
import type { FolderChipActions } from "@/components/gallery/use-folder-actions";
import { useFolderDrag } from "@/components/gallery/use-folder-drag";
import { FilterChip } from "@/components/shared/FilterChip";
import type { Folder } from "@/stores/use-folder-store";
import { useGalleryUIStore } from "@/stores/use-gallery-ui-store";

interface GalleryFolderBarProps {
  folders: Folder[];
  totalCount: number;
  /** Thumbnail count per folder id (unfiled ones under NO_FOLDER_ID). */
  folderCounts: Record<string, number>;
  actions: FolderChipActions;
}

/** Folder filter bar above the gallery grid: All, No folder and each folder chip. */
export function GalleryFolderBar({
  folders,
  totalCount,
  folderCounts,
  actions,
}: GalleryFolderBarProps) {
  const selectedFolderId = useGalleryUIStore((s) => s.selectedFolderId);
  const setSelectedFolderId = useGalleryUIStore((s) => s.setSelectedFolderId);
  const drag = useFolderDrag(actions);
  const noFolderCount = folderCounts[NO_FOLDER_ID] ?? 0;
  const toggle = (id: string) =>
    setSelectedFolderId(selectedFolderId === id ? null : id);

  return (
    <div className="scrollbar-none bs-island bs-island-pill bs-header-offset absolute top-2 left-3 z-[35] flex max-w-[calc(100%-1.5rem)] items-center gap-1 overflow-x-auto p-1">
      <FilterChip
        active={selectedFolderId === null}
        count={totalCount}
        onClick={() => setSelectedFolderId(null)}
      >
        All
      </FilterChip>
      {noFolderCount > 0 && (
        <FilterChip
          active={selectedFolderId === NO_FOLDER_ID}
          count={noFolderCount}
          onClick={() => toggle(NO_FOLDER_ID)}
        >
          No folder
        </FilterChip>
      )}
      {folders.map((folder) => (
        <GalleryFolderChip
          actions={actions}
          count={folderCounts[folder.id] ?? 0}
          drag={drag}
          folder={folder}
          key={folder.id}
          onToggleSelected={() => toggle(folder.id)}
          selected={selectedFolderId === folder.id}
        />
      ))}
    </div>
  );
}
