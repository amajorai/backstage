import { useState } from "react";
import {
  type DropSide,
  encodeGalleryDrag,
  parseGalleryDrag,
} from "@/components/gallery/folder-moves";
import { setDragPreview } from "@/lib/drag-preview";
import type { Folder } from "@/stores/use-folder-store";

interface FolderDropHandlers {
  /** Thumbnails dropped on a folder chip. */
  onDropThumbnails: (ids: string[], folder: Folder) => void;
  /** A folder chip dropped before or after another one. */
  onReorder: (
    draggedId: string,
    targetId: string,
    side: DropSide | null
  ) => void;
}

/**
 * Drag and drop for the gallery folder chips: chips can be reordered, and
 * thumbnails dragged from the grid can be dropped on a chip.
 */
export function useFolderDrag({
  onDropThumbnails,
  onReorder,
}: FolderDropHandlers) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [over, setOver] = useState<{
    id: string;
    side: DropSide | null;
  } | null>(null);

  const reset = () => {
    setDraggingId(null);
    setOver(null);
  };

  /** Drag and drop event handlers for one chip. */
  const chipProps = (folder: Folder) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.stopPropagation();
      setDraggingId(folder.id);
      e.dataTransfer.setData(
        "text/plain",
        encodeGalleryDrag({ kind: "folder", id: folder.id })
      );
      e.dataTransfer.effectAllowed = "move";
      setDragPreview(e.dataTransfer, { label: folder.name, icon: "folder" });
    },
    onDragEnter: (e: React.DragEvent) => {
      e.preventDefault();
      setOver((prev) => ({ id: folder.id, side: prev?.side ?? null }));
    },
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const rect = e.currentTarget.getBoundingClientRect();
      const side = e.clientX < rect.left + rect.width / 2 ? "before" : "after";
      setOver({ id: folder.id, side });
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
        setOver(null);
      }
    },
    onDragEnd: reset,
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const side = over?.side ?? null;
      reset();
      const drag = parseGalleryDrag(e.dataTransfer.getData("text/plain"));
      if (drag?.kind === "thumbnails") {
        onDropThumbnails(drag.ids, folder);
      } else if (drag?.kind === "folder") {
        onReorder(drag.id, folder.id, side);
      }
    },
  });

  return {
    chipProps,
    /** True for the chip being dragged. */
    isDragging: (id: string) => draggingId === id,
    /** True while thumbnails (not a chip) hover over this chip. */
    isThumbnailTarget: (id: string) => over?.id === id && draggingId === null,
    /** Where the reorder line shows on this chip while another chip hovers it. */
    dropSide: (id: string): DropSide | null =>
      over?.id === id && draggingId !== null && draggingId !== id
        ? over.side
        : null,
  };
}

export type FolderDrag = ReturnType<typeof useFolderDrag>;
