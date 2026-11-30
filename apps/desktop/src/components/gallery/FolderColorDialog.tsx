import { Button } from "@repo/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@repo/ui/dialog";
import { FolderColorPicker } from "@/components/FolderColorPicker";
import { type Folder, useFolderStore } from "@/stores/use-folder-store";

/** Picks a new color for a gallery folder; picking one saves and closes. */
export function FolderColorDialog({
  folder,
  onClose,
}: {
  folder: Folder | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open={folder !== null}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Folder Color</DialogTitle>
        </DialogHeader>
        <FolderColorPicker
          onChange={(color) => {
            if (folder) {
              useFolderStore.getState().updateFolderColor(folder.id, color);
            }
            onClose();
          }}
          value={folder?.color ?? null}
        />
        <DialogFooter>
          <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
