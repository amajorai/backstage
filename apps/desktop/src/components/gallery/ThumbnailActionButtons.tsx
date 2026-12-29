// biome-ignore-all lint/style/useFilenamingConvention: the gallery components are PascalCase files; renaming this one pulls its importers into an unrelated change
import { buttonVariants } from "@repo/ui/button";
import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerItem,
  DropDrawerSeparator,
  DropDrawerTrigger,
} from "@repo/ui/dropdrawer";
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
import {
  click as clickSound,
  delete_ as deleteSound,
  download as downloadSound,
} from "@/lib/sounds";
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
    // biome-ignore lint/a11y/noStaticElementInteractions: the row only keeps clicks on its buttons from also opening the card; the buttons are the controls.
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: as above, the row is not a control.
    // biome-ignore lint/a11y/useKeyWithClickEvents: as above, each button has its own keyboard.
    <div
      className="z-10 flex shrink-0 gap-1"
      onClick={(e) => e.stopPropagation()}
    >
      <Tooltip>
        <TooltipTrigger
          aria-label="Auto Rename with AI"
          className={ACTION_BUTTON_CLASS}
          onClick={async (e) => {
            e.stopPropagation();
            clickSound();
            await onAutoRename(thumbnail);
          }}
        >
          <Sparkles className="size-4" />
        </TooltipTrigger>
        <TooltipContent>Auto Rename with AI</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          aria-label="Remove Background"
          className={ACTION_BUTTON_CLASS}
          onClick={(e) => {
            clickSound();
            onRemoveBackground(e, thumbnail);
          }}
        >
          <Wand2 className="size-4" />
        </TooltipTrigger>
        <TooltipContent>Remove Background</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          aria-label="Export"
          className={ACTION_BUTTON_CLASS}
          onClick={(e) => {
            e.stopPropagation();
            downloadSound();
            onExportClick(thumbnail);
          }}
        >
          <Download className="size-4" />
        </TooltipTrigger>
        <TooltipContent>Export</TooltipContent>
      </Tooltip>
      {/* The menu is a portal popup: the tile clips its own content
          (overflow-hidden), so a menu drawn inside it loses its header. */}
      <DropDrawer onOpenChange={(open) => open && loadSize()}>
        <Tooltip>
          <TooltipTrigger
            render={
              <DropDrawerTrigger
                aria-label="More"
                className={ACTION_BUTTON_CLASS}
              />
            }
          >
            <MoreHorizontal className="size-4" />
          </TooltipTrigger>
          <TooltipContent>More</TooltipContent>
        </Tooltip>
        <DropDrawerContent align="end" className="w-48" side="top">
          <ProjectInfo
            nameClassName="truncate"
            project={thumbnail}
            sizeBytes={sizeBytes}
          />
          <DropDrawerSeparator />
          <DropDrawerItem
            onClick={async () => {
              clickSound();
              await duplicateThumbnail(thumbnail.id);
              toast.success("Thumbnail duplicated");
            }}
          >
            <Copy className="mr-2 size-4" />
            Duplicate
          </DropDrawerItem>
          <DropDrawerItem
            onClick={() => {
              clickSound();
              onRename(thumbnail);
            }}
          >
            <Pencil className="mr-2 size-4" />
            Rename
          </DropDrawerItem>
          <DropDrawerItem
            onClick={() => {
              clickSound();
              onAddColorBackground(thumbnail);
            }}
          >
            <PaintBucket className="mr-2 size-4" />
            Add Color Background
          </DropDrawerItem>
          <DropDrawerItem
            onClick={() => {
              clickSound();
              onArchive(thumbnail);
            }}
          >
            <Archive className="mr-2 size-4" />
            Archive
          </DropDrawerItem>
          <DropDrawerItem
            className="text-destructive focus:text-destructive"
            onClick={() => {
              deleteSound();
              onDelete(thumbnail);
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
