// biome-ignore-all lint/style/useFilenamingConvention: the shared components are PascalCase files; renaming this one pulls its importers into an unrelated change
import { toast } from "@yusufceng1z/ding-react";
import { useState } from "react";
import { FolderColorPicker } from "@/components/FolderColorPicker";
import { NameInputDialog } from "@/components/shared/NameInputDialog";

interface NewFolderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Creates the folder; the dialog then shows a toast, resets and closes. */
  onCreate: (name: string, color: string | null) => Promise<unknown>;
}

/** Name and color form for a new gallery or archive folder. */
export function NewFolderDialog({
  open,
  onOpenChange,
  title,
  onCreate,
}: NewFolderDialogProps) {
  const [name, setName] = useState("");
  const [color, setColor] = useState<string | null>(null);

  const setOpen = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setName("");
      setColor(null);
    }
  };

  return (
    <NameInputDialog
      autoFocus
      onOpenChange={setOpen}
      onSubmit={async (folderName) => {
        await onCreate(folderName, color);
        toast.success(`Folder "${folderName}" created`);
        setOpen(false);
      }}
      onValueChange={setName}
      open={open}
      placeholder="Folder name"
      submitLabel="Create"
      title={title}
      value={name}
    >
      <FolderColorPicker onChange={setColor} value={color} />
    </NameInputDialog>
  );
}
