import { Button } from "@repo/ui/button";
import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerItem,
  DropDrawerSeparator,
  DropDrawerTrigger,
} from "@repo/ui/dropdrawer";
import { useHoldMenu } from "@repo/ui/hooks/use-touch";
import { FolderPlus, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { TooltipButton } from "@/components/shared/TooltipButton";
import * as sounds from "@/lib/sounds";
import type { ArchiveFolder } from "@/stores/use-archive-store";

interface ArchiveFolderTabsProps {
  folders: ArchiveFolder[];
  selectedFolderId: string | null;
  onSelect: (id: string | null) => void;
  onCreate: () => void;
  onRename: (folder: ArchiveFolder) => void;
  onDelete: (folder: ArchiveFolder) => void;
}

function FolderTab({
  active,
  color,
  onClick,
  children,
}: {
  active: boolean;
  color?: string | null;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      className={
        active
          ? "bg-secondary text-secondary-foreground"
          : "text-muted-foreground"
      }
      onClick={() => {
        sounds.click();
        onClick();
      }}
      size="sm"
      style={color ? { color } : undefined}
      variant="ghost"
    >
      {children}
    </Button>
  );
}

/** One folder: a tap filters by it, its dots or a hold open its menu. */
function FolderItem({
  active,
  folder,
  onSelect,
  onRename,
  onDelete,
}: {
  active: boolean;
  folder: ArchiveFolder;
  onSelect: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const hold = useHoldMenu();
  return (
    <div
      className="group relative flex pointer-coarse:select-none items-center"
      {...hold}
    >
      <FolderTab active={active} color={folder.color} onClick={onSelect}>
        {folder.name}
      </FolderTab>
      <DropDrawer>
        <DropDrawerTrigger
          className="flex h-5 w-5 items-center justify-center rounded opacity-0 pointer-coarse:opacity-100 hover:bg-accent group-hover:opacity-100"
          title="Folder options"
        >
          <MoreHorizontal className="size-3" />
        </DropDrawerTrigger>
        <DropDrawerContent align="start" className="w-40">
          <DropDrawerItem
            onClick={() => {
              sounds.click();
              onRename();
            }}
          >
            <Pencil className="mr-2 size-4" />
            Rename
          </DropDrawerItem>
          <DropDrawerSeparator />
          <DropDrawerItem
            className="text-destructive focus:text-destructive"
            onClick={() => {
              sounds.delete_();
              onDelete();
            }}
          >
            <Trash2 className="mr-2 size-4" />
            Delete
          </DropDrawerItem>
        </DropDrawerContent>
      </DropDrawer>
    </div>
  );
}

/** Archive folder filter tabs with rename and delete menus and a new folder button. */
export function ArchiveFolderTabs({
  folders,
  selectedFolderId,
  onSelect,
  onCreate,
  onRename,
  onDelete,
}: ArchiveFolderTabsProps) {
  return (
    <div className="flex items-center gap-1">
      <FolderTab
        active={selectedFolderId === null}
        onClick={() => onSelect(null)}
      >
        All
      </FolderTab>
      {folders.map((folder) => (
        <FolderItem
          active={selectedFolderId === folder.id}
          folder={folder}
          key={folder.id}
          onDelete={() => onDelete(folder)}
          onRename={() => onRename(folder)}
          onSelect={() => onSelect(folder.id)}
        />
      ))}
      <TooltipButton
        aria-label="New archive folder"
        onClick={onCreate}
        size="icon-sm"
        title="New folder"
        tooltip="New archive folder"
        variant="ghost"
      >
        <FolderPlus className="size-4" />
      </TooltipButton>
    </div>
  );
}
