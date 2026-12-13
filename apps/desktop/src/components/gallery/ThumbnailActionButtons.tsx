import { buttonVariants } from "@repo/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@repo/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import { toast } from "@yusufceng1z/ding-react";
import {
  Archive,
  Copy,
  Download,
  MoreHorizontal,
  PaintBucket,
  Pencil,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import { ProjectInfo, useProjectSize } from "@/components/gallery/ProjectInfo";
import type { ThumbnailActions } from "@/components/gallery/thumbnail-actions";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import type { ThumbnailItem } from "@/stores/use-gallery-store";
import { useGalleryStore } from "@/stores/use-gallery-store";

interface ThumbnailActionButtonsProps extends ThumbnailActions {
  thumbnail: ThumbnailItem;
}

/** Icon button on the tile's dark hover gradient. */
const ACTION_BUTTON_CLASS = cn(
  buttonVariants({ size: "icon-sm", variant: "ghost" }),
  "text-white"
);

export function ThumbnailActionButtons({
  thumbnail,
  onExportClick,
  onRemoveBackground,
  onRename,
  onDelete,
  onArchive,
  onAutoRename,
  onAddColorBackground,
}: ThumbnailActionButtonsProps) {
  const { sizeBytes, load: loadSize } = useProjectSize(thumbnail.id);
  const duplicateThumbnail = useGalleryStore((s) => s.duplicateThumbnail);

  return (
    <div
      className="z-10 flex shrink-0 gap-1"
      onClick={(e) => e.stopPropagation()}
    >
      <Tooltip>
        <TooltipTrigger
          className={ACTION_BUTTON_CLASS}
          onClick={async (e) => {
            e.stopPropagation();
            sounds.click();
            await onAutoRename(thumbnail);
          }}
        >
          <Sparkles className="size-4" />
        </TooltipTrigger>
        <TooltipContent>Auto Rename with AI</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          className={ACTION_BUTTON_CLASS}
          onClick={(e) => {
            sounds.click();
            onRemoveBackground(e, thumbnail);
          }}
        >
          <Wand2 className="size-4" />
        </TooltipTrigger>
        <TooltipContent>Remove Background</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          className={ACTION_BUTTON_CLASS}
          onClick={(e) => {
            e.stopPropagation();
            sounds.download();
            onExportClick(thumbnail);
          }}
        >
          <Download className="size-4" />
        </TooltipTrigger>
        <TooltipContent>Export</TooltipContent>
      </Tooltip>
      {/* The menu is a portal popup: the tile clips its own content
          (overflow-hidden), so a menu drawn inside it loses its header. */}
      <DropdownMenu onOpenChange={(open) => open && loadSize()}>
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                aria-label="More"
                className={ACTION_BUTTON_CLASS}
              />
            }
          >
            <MoreHorizontal className="size-4" />
          </TooltipTrigger>
          <TooltipContent>More</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-48" side="top">
          <ProjectInfo
            nameClassName="truncate"
            project={thumbnail}
            sizeBytes={sizeBytes}
          />
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={async () => {
              sounds.click();
              await duplicateThumbnail(thumbnail.id);
              toast.success("Thumbnail duplicated");
            }}
          >
            <Copy className="mr-2 size-4" />
            Duplicate
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              sounds.click();
              onRename(thumbnail);
            }}
          >
            <Pencil className="mr-2 size-4" />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              sounds.click();
              onAddColorBackground(thumbnail);
            }}
          >
            <PaintBucket className="mr-2 size-4" />
            Add Color Background
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              sounds.click();
              onArchive(thumbnail);
            }}
          >
            <Archive className="mr-2 size-4" />
            Archive
          </DropdownMenuItem>
          <DropdownMenuItem
            className="text-destructive focus:text-destructive"
            onClick={() => {
              sounds.delete_();
              onDelete(thumbnail);
            }}
          >
            <Trash2 className="mr-2 size-4" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
