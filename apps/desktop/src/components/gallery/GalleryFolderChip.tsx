import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@repo/ui/context-menu";
import { CircleUser, FolderOpen, X } from "lucide-react";
import { useState } from "react";
import type { FolderChipActions } from "@/components/gallery/use-folder-actions";
import type { FolderDrag } from "@/components/gallery/use-folder-drag";
import { ContextMenuGroups } from "@/components/shared/ContextMenuGroups";
import { isComposing } from "@/lib/shortcut-match";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import type { Folder } from "@/stores/use-folder-store";

interface GalleryFolderChipProps {
  folder: Folder;
  count: number;
  selected: boolean;
  onToggleSelected: () => void;
  drag: FolderDrag;
  actions: FolderChipActions;
}

/** One draggable folder chip in the gallery folder bar, with inline rename and a context menu. */
export function GalleryFolderChip({
  folder,
  count,
  selected,
  onToggleSelected,
  drag,
  actions,
}: GalleryFolderChipProps) {
  // The draft name while renaming inline, null otherwise.
  const [draftName, setDraftName] = useState<string | null>(null);
  const Icon = folder.isCharacterSet ? CircleUser : FolderOpen;
  const dropSide = drag.dropSide(folder.id);

  const commitRename = async () => {
    const name = draftName?.trim();
    if (name && name !== folder.name) {
      await actions.onRename(folder, name);
    }
    setDraftName(null);
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          className={cn(
            "group relative flex shrink-0 cursor-grab items-center gap-1 rounded-md px-2.5 py-1 text-sm transition-all active:cursor-grabbing",
            selected
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground",
            drag.isDragging(folder.id) && "opacity-40",
            drag.isThumbnailTarget(folder.id) && "scale-110 ring-2 ring-primary"
          )}
          {...drag.chipProps(folder)}
        >
          {dropSide && (
            <div
              className={cn(
                "absolute top-1 bottom-1 z-10 w-0.5 rounded-full bg-primary",
                dropSide === "before" ? "-left-1" : "-right-1"
              )}
            />
          )}
          <button
            className="flex items-center gap-1.5"
            onClick={() => {
              sounds.click();
              onToggleSelected();
            }}
            type="button"
          >
            <Icon
              className="size-3.5 shrink-0"
              style={folder.color ? { color: folder.color } : undefined}
            />
            {draftName === null ? (
              folder.name
            ) : (
              <input
                autoFocus
                className="w-20 min-w-0 bg-transparent outline-none"
                onBlur={commitRename}
                onChange={(e) => setDraftName(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (isComposing(e)) {
                    return;
                  }
                  if (e.key === "Enter") {
                    commitRename();
                  } else if (e.key === "Escape") {
                    setDraftName(null);
                  }
                }}
                value={draftName}
              />
            )}
            <span
              className="rounded px-1 py-0.5 text-xs tabular-nums backdrop-blur-sm"
              style={{
                backgroundColor: selected
                  ? "rgba(255,255,255,0.2)"
                  : "rgba(128,128,128,0.15)",
                color: selected ? "inherit" : undefined,
              }}
            >
              {count}
            </span>
          </button>
          <div
            className={cn(
              "max-w-0 overflow-hidden transition-[max-width,opacity] duration-200 ease-out group-hover:max-w-[20px] pointer-coarse:max-w-[20px] pointer-coarse:opacity-100",
              selected
                ? "max-w-[20px] opacity-60 group-hover:opacity-100"
                : "opacity-0 group-hover:opacity-100"
            )}
          >
            <button
              className="ml-0.5 rounded"
              onClick={(e) => {
                e.stopPropagation();
                sounds.delete_();
                actions.onDelete(folder);
              }}
              title="Delete folder"
              type="button"
            >
              <X className="size-3" />
            </button>
          </div>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-44">
        <ContextMenuGroups
          groups={[
            [
              { label: "Rename", run: () => setDraftName(folder.name) },
              {
                label: "Change Color",
                run: () => actions.onChangeColor(folder),
              },
            ],
            [
              {
                label: folder.isCharacterSet
                  ? "Unmark as Character Set"
                  : "Mark as Character Set",
                run: () => actions.onToggleCharacterSet(folder),
              },
            ],
            [{ label: "Archive Folder", run: () => actions.onArchive(folder) }],
            [
              {
                label: "Delete",
                destructive: true,
                run: () => actions.onDelete(folder),
              },
            ],
          ]}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}
