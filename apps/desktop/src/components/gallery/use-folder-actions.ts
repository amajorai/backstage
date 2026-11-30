import { useState } from "react";
import { sileo } from "sileo";
import {
  type DropSide,
  folderMoveMessage,
  reorderIds,
} from "@/components/gallery/folder-moves";
import { type Folder, useFolderStore } from "@/stores/use-folder-store";
import {
  type ThumbnailItem,
  useGalleryStore,
} from "@/stores/use-gallery-store";
import { useGalleryUIStore } from "@/stores/use-gallery-ui-store";

/**
 * Gallery folder operations (move thumbnails in, reorder, rename, archive,
 * delete) and the folder targets of the delete and color dialogs.
 */
export function useFolderActions(thumbnails: ThumbnailItem[]) {
  const [deleteTarget, setDeleteTarget] = useState<Folder | null>(null);
  const [colorTarget, setColorTarget] = useState<Folder | null>(null);
  const folderStore = useFolderStore.getState;

  /** Clears the folder filter when it points at a folder that goes away. */
  const leaveFolder = (folderId: string) => {
    const ui = useGalleryUIStore.getState();
    if (ui.selectedFolderId === folderId) {
      ui.setSelectedFolderId(null);
    }
  };

  /** Moves thumbnails into a folder (null: out of folders). `count` adds "N items" to the toast. */
  const moveThumbnails = async (
    ids: string[],
    folder: Folder | null,
    { count }: { count: boolean }
  ) => {
    const { setThumbnailFolder } = useGalleryStore.getState();
    await Promise.all(
      ids.map((id) => setThumbnailFolder(id, folder?.id ?? null))
    );
    sileo.success({
      title: folderMoveMessage(
        folder?.name ?? null,
        count ? ids.length : undefined
      ),
    });
  };

  const archiveFolder = async (folder: Folder) => {
    const ids = thumbnails
      .filter((t) => t.folderId === folder.id)
      .map((t) => t.id);
    if (ids.length === 0) {
      sileo.info({ title: `Folder "${folder.name}" is empty` });
      return;
    }
    const { useArchiveStore } = await import("@/stores/use-archive-store");
    const archive = useArchiveStore.getState();
    const archiveFolder = await archive.createArchiveFolder(folder.name);
    await useGalleryStore.getState().archiveThumbnailsBatch(ids);
    await archive.moveItemsBatchToArchiveFolder(ids, archiveFolder.id);
    leaveFolder(folder.id);
    sileo.success({
      title: `Archived folder "${folder.name}" (${ids.length} items)`,
    });
  };

  const confirmDelete = async () => {
    if (!deleteTarget) {
      return;
    }
    await folderStore().deleteFolder(deleteTarget.id);
    setDeleteTarget(null);
    leaveFolder(deleteTarget.id);
    sileo.success({ title: `Folder "${deleteTarget.name}" deleted` });
  };

  const reorder = async (
    draggedId: string,
    targetId: string,
    side: DropSide | null
  ) => {
    const ids = folderStore().folders.map((f) => f.id);
    const order = reorderIds(ids, draggedId, targetId, side);
    if (order) {
      await folderStore().reorderFolders(order);
    }
  };

  return {
    moveThumbnails,
    deleteTarget,
    setDeleteTarget,
    confirmDelete,
    colorTarget,
    setColorTarget,
    /** What a folder chip can do. */
    chip: {
      onRename: (folder: Folder, name: string) =>
        folderStore().renameFolder(folder.id, name),
      onChangeColor: setColorTarget,
      onToggleCharacterSet: (folder: Folder) =>
        folderStore().toggleCharacterSet(folder.id, !folder.isCharacterSet),
      onArchive: archiveFolder,
      onDelete: setDeleteTarget,
      onDropThumbnails: (ids: string[], folder: Folder) =>
        moveThumbnails(ids, folder, { count: true }),
      onReorder: reorder,
    },
  };
}

export type FolderChipActions = ReturnType<typeof useFolderActions>["chip"];
