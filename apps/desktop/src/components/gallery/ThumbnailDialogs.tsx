// biome-ignore-all lint/style/useFilenamingConvention: the gallery components are PascalCase files; renaming this one pulls its importers into an unrelated change
import { toast } from "@yusufceng1z/ding-react";
import { FolderOpen, GalleryThumbnails } from "lucide-react";
import type { ThumbnailDialogState } from "@/components/gallery/use-thumbnail-dialog";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { FolderPickerDialog } from "@/components/shared/FolderPickerDialog";
import { NameInputDialog } from "@/components/shared/NameInputDialog";
import type { Folder } from "@/stores/use-folder-store";
import { useGalleryStore } from "@/stores/use-gallery-store";
import { useGalleryUIStore } from "@/stores/use-gallery-ui-store";
import { useSelectionStore } from "@/stores/use-selection-store";

interface ThumbnailDialogsProps {
  dialog: ThumbnailDialogState;
  folders: Folder[];
  moveThumbnails: (
    ids: string[],
    folder: Folder | null,
    options: { count: boolean }
  ) => Promise<void>;
}

/**
 * Rename, move to trash and move to folder for one thumbnail, plus the
 * bulk move of the selection that the bottom toolbar opens.
 */
export function ThumbnailDialogs({
  dialog,
  folders,
  moveThumbnails,
}: ThumbnailDialogsProps) {
  const { kind, thumbnail, close } = dialog;
  const bulkMoveOpen = useGalleryUIStore((s) => s.bulkMoveFolderOpen);
  const setBulkMoveOpen = useGalleryUIStore((s) => s.setBulkMoveFolderOpen);

  const closeMove = () => {
    close();
    setBulkMoveOpen(false);
  };

  const moveTo = async (folderId: string | null) => {
    const folder = folders.find((f) => f.id === folderId) ?? null;
    if (bulkMoveOpen) {
      const selection = useSelectionStore.getState();
      await moveThumbnails([...selection.selectedIds], folder, { count: true });
      setBulkMoveOpen(false);
      selection.clearSelection();
    } else if (thumbnail) {
      await moveThumbnails([thumbnail.id], folder, { count: false });
      close();
    }
  };

  return (
    <>
      <NameInputDialog
        onOpenChange={(open) => !open && close()}
        onSubmit={(name) => {
          if (thumbnail) {
            useGalleryStore.getState().updateThumbnailName(thumbnail.id, name);
            toast.success("Thumbnail renamed");
            close();
          }
        }}
        onValueChange={dialog.setName}
        open={kind === "rename"}
        placeholder="Enter new name"
        submitLabel="Rename"
        title="Rename Thumbnail"
        value={dialog.name}
      />
      <ConfirmDialog
        confirmLabel="Delete"
        description={`"${thumbnail?.name}" will be moved to trash. You can restore it within 30 days.`}
        onConfirm={async () => {
          if (thumbnail) {
            const moved = await useGalleryStore
              .getState()
              .deleteThumbnail(thumbnail.id);
            if (moved) {
              toast.info("Moved to trash");
            } else {
              toast.error(
                "Could not move the project to the trash. It is still in your gallery."
              );
            }
            close();
          }
        }}
        onOpenChange={(open) => !open && close()}
        open={kind === "delete"}
        title="Move to Trash?"
        tone="destructive-soft"
      />
      <FolderPickerDialog
        activeId={bulkMoveOpen ? undefined : thumbnail?.folderId}
        footnote={
          folders.length === 0 && (
            <p className="px-3 py-2 text-muted-foreground text-sm">
              No folders yet. Right-click the gallery to create one.
            </p>
          )
        }
        onOpenChange={(open) => !open && closeMove()}
        onPick={moveTo}
        open={kind === "move" || bulkMoveOpen}
        options={[
          { id: null, label: "No folder", icon: GalleryThumbnails },
          ...folders.map((f) => ({
            id: f.id,
            label: f.name,
            icon: FolderOpen,
          })),
        ]}
        title="Move to Folder"
      />
    </>
  );
}
