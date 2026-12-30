import { useFolderStore } from "@/stores/use-folder-store";
import { useGalleryStore } from "@/stores/use-gallery-store";

/**
 * Deletes a folder and keeps its projects, which then count as unfiled.
 * False when it could not be deleted and is still there.
 */
export async function deleteGalleryFolder(id: string): Promise<boolean> {
  await useFolderStore.getState().deleteFolder(id);
  if (useFolderStore.getState().folders.some((folder) => folder.id === id)) {
    return false;
  }
  useGalleryStore.getState().leaveDeletedFolder(id);
  return true;
}
