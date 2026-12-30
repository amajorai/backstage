// The buttons below the list.
import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerItem,
  DropDrawerTrigger,
} from "@repo/ui/dropdrawer";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import { Copy, FolderPlus, Plus, Sparkles, Trash2 } from "lucide-react";
import { useCallback } from "react";
import { useAutoRename } from "@/components/editor/layers-panel/use-auto-rename";
import { click as playClick, delete_ as playDelete } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { useEditorStore } from "@/stores/editor-store-context";

function groupHint(selected: number): string {
  if (selected === 0) {
    return "New group";
  }
  return selected === 1
    ? "Group selected layer"
    : `Group ${selected} selected layers`;
}

export function LayersFooter() {
  const {
    activeLayerIds,
    addEmptyLayer,
    createGroup,
    duplicateLayers,
    layers,
    removeLayers,
  } = useEditorStore();
  const { handleAutoRenameActive, handleAutoRenameAll, isRenaming } =
    useAutoRename();

  const handleCreateGroup = useCallback(() => {
    if (activeLayerIds.length >= 1) {
      createGroup(activeLayerIds, "Group");
    }
  }, [activeLayerIds, createGroup]);

  return (
    <div className="flex shrink-0 items-center px-2 py-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            className="flex size-6 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
            onClick={() => {
              playClick();
              addEmptyLayer();
            }}
            type="button"
          >
            <Plus className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Add layer</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            className="flex size-6 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
            disabled={activeLayerIds.length === 0}
            onClick={() => {
              playClick();
              // One undo step, groups copied whole (B5)
              duplicateLayers(activeLayerIds);
            }}
            type="button"
          >
            <Copy className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Duplicate layer</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            className="flex size-6 items-center justify-center rounded text-muted-foreground transition-colors hover:text-destructive disabled:pointer-events-none disabled:opacity-30"
            disabled={activeLayerIds.length === 0 || layers.length <= 1}
            onClick={() => {
              playDelete();
              // One undo step, and locked layers are kept (B5)
              removeLayers(activeLayerIds);
            }}
            type="button"
          >
            <Trash2 className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Delete layer</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            className="flex size-6 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
            disabled={activeLayerIds.length === 0}
            onClick={() => {
              playClick();
              handleCreateGroup();
            }}
            type="button"
          >
            <FolderPlus className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent>{groupHint(activeLayerIds.length)}</TooltipContent>
      </Tooltip>
      <DropDrawer>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropDrawerTrigger
              className="flex size-6 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
              disabled={isRenaming}
            >
              <Sparkles
                className={cn("size-3.5", isRenaming && "animate-pulse")}
              />
            </DropDrawerTrigger>
          </TooltipTrigger>
          <TooltipContent>Auto-rename with AI</TooltipContent>
        </Tooltip>
        <DropDrawerContent align="start" side="top">
          <DropDrawerItem
            disabled={activeLayerIds.length === 0}
            onClick={() => {
              playClick();
              handleAutoRenameActive();
            }}
          >
            Active layer
          </DropDrawerItem>
          <DropDrawerItem
            onClick={() => {
              playClick();
              handleAutoRenameAll();
            }}
          >
            All layers
          </DropDrawerItem>
        </DropDrawerContent>
      </DropDrawer>
    </div>
  );
}
