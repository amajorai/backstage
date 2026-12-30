import { toast } from "@yusufceng1z/ding-react";
import { useState } from "react";
import { bulkActionTitle } from "@/components/gallery/bulk-action-titles";
import { reportNotDuplicated } from "@/components/gallery/duplicate-project";
import {
  type QueueInput,
  selectedQueueInputs,
} from "@/components/gallery/thumbnail-query";
import { useAutoRenameQueue } from "@/stores/use-auto-rename-queue";
import { useBackgroundRemovalQueue } from "@/stores/use-background-removal-queue";
import { useGalleryStore } from "@/stores/use-gallery-store";
import { useSelectionStore } from "@/stores/use-selection-store";

/** The selection as ids (selection order) and as queue items (gallery order). */
function readSelection(): { ids: string[]; items: QueueInput[] } {
  const { selectedIds } = useSelectionStore.getState();
  return {
    ids: Array.from(selectedIds),
    items: selectedQueueInputs(
      useGalleryStore.getState().thumbnails,
      selectedIds
    ),
  };
}

/** Toasts the result of a bulk action and clears the selection. */
function finish(title: string) {
  toast.success(title);
  useSelectionStore.getState().clearSelection();
}

/**
 * What the bottom toolbar does with the selected gallery thumbnails, plus the
 * open state of its move to trash and color background dialogs. Duplicate
 * and move to trash report while they run.
 */
export function useBulkActions() {
  const [isDuplicating, setIsDuplicating] = useState(false);
  const [isTrashing, setIsTrashing] = useState(false);
  const [trashDialogOpen, setTrashDialogOpen] = useState(false);
  const [colorDialogOpen, setColorDialogOpen] = useState(false);

  const gallery = useGalleryStore.getState;

  const duplicate = async () => {
    if (isDuplicating) {
      return;
    }
    setIsDuplicating(true);
    try {
      const { ids } = readSelection();
      const copies = await gallery().duplicateThumbnailsBatch(ids);
      if (copies > 0) {
        finish(bulkActionTitle.duplicated(copies));
      }
      reportNotDuplicated(ids.length - copies);
    } finally {
      setIsDuplicating(false);
    }
  };

  const moveToTrash = async () => {
    setIsTrashing(true);
    try {
      const { ids } = readSelection();
      await gallery().deleteThumbnailsBatch(ids);
      setTrashDialogOpen(false);
      finish(bulkActionTitle.trashed(ids.length));
    } catch {
      toast.error(
        "Could not move the projects to the trash. They are still in your gallery."
      );
    } finally {
      setIsTrashing(false);
    }
  };

  const archive = async () => {
    const { ids } = readSelection();
    try {
      await gallery().archiveThumbnailsBatch(ids);
      finish(bulkActionTitle.archived(ids.length));
    } catch {
      toast.error(
        "Could not archive the projects. They are still in your gallery."
      );
    }
  };

  const removeBackground = () => {
    const { items } = readSelection();
    useBackgroundRemovalQueue.getState().addToQueue(items);
    finish(bulkActionTitle.queuedBackgroundRemoval(items.length));
  };

  const addColorBackground = (color: string) => {
    const { items } = readSelection();
    useBackgroundRemovalQueue
      .getState()
      .addColorBgToQueue(items.map((item) => ({ ...item, color })));
    finish(bulkActionTitle.queuedColorBackground(items.length));
  };

  const autoRename = () => {
    const { items } = readSelection();
    useAutoRenameQueue.getState().addToQueue(items);
    finish(bulkActionTitle.queuedRename(items.length));
  };

  return {
    isDuplicating,
    isTrashing,
    trashDialogOpen,
    setTrashDialogOpen,
    colorDialogOpen,
    setColorDialogOpen,
    duplicate,
    moveToTrash,
    archive,
    removeBackground,
    addColorBackground,
    autoRename,
  };
}
