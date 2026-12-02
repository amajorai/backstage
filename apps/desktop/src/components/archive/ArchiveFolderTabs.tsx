import { Button } from "@repo/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@repo/ui/dropdown-menu";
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
        <div className="group relative flex items-center" key={folder.id}>
          <FolderTab
            active={selectedFolderId === folder.id}
            color={folder.color}
            onClick={() => onSelect(folder.id)}
          >
            {folder.name}
          </FolderTab>
          <DropdownMenu>
            <DropdownMenuTrigger
              className="flex h-5 w-5 items-center justify-center rounded opacity-0 hover:bg-accent group-hover:opacity-100"
              title="Folder options"
            >
              <MoreHorizontal className="size-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-40">
              <DropdownMenuItem
                onClick={() => {
                  sounds.click();
                  onRename(folder);
                }}
              >
                <Pencil className="mr-2 size-4" />
                Rename
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onClick={() => {
                  sounds.delete_();
                  onDelete(folder);
                }}
              >
                <Trash2 className="mr-2 size-4" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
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
