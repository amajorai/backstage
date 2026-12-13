import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaClose,
  CredenzaContent,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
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
    <Credenza
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open={folder !== null}
    >
      <CredenzaContent>
        <CredenzaHeader>
          <CredenzaTitle>Folder Color</CredenzaTitle>
        </CredenzaHeader>
        <FolderColorPicker
          onChange={(color) => {
            if (folder) {
              useFolderStore.getState().updateFolderColor(folder.id, color);
            }
            onClose();
          }}
          value={folder?.color ?? null}
        />
        <CredenzaFooter>
          <CredenzaClose render={<Button variant="ghost" />}>Cancel</CredenzaClose>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}
