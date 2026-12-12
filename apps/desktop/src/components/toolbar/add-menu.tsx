import { buttonVariants } from "@repo/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@repo/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import {
  CircleDot,
  FileVideo,
  FolderPlus,
  Image,
  LayoutTemplate,
  Plus,
  Video,
} from "lucide-react";
import { useCallback, useState } from "react";
import { openAndLoadImages } from "@/lib/image-file-utils";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { useGalleryStore } from "@/stores/use-gallery-store";
import { CaptureToolbarMenuItem } from "@/studio/capture-bridge/CaptureToolbarEntry";
import { openRecorder } from "@/studio/stores/studio-ui-store";
import { importVideoFromDisk } from "@/studio/studio-actions";

interface AddMenuProps {
  onAddVideoClick: () => void;
  onNewProjectClick: () => void;
  onNewFolderClick?: () => void;
  /** Content rendered inside the trigger button (replaces default Plus icon). */
  triggerContent?: React.ReactNode;
  triggerClassName?: string;
  className?: string;
}

export function AddMenu({
  onAddVideoClick,
  onNewProjectClick,
  onNewFolderClick,
  triggerContent,
  triggerClassName,
  className,
}: AddMenuProps) {
  const [open, setOpen] = useState(false);
  const addThumbnail = useGalleryStore((s) => s.addThumbnail);

  const handleAddImage = useCallback(async () => {
    sounds.click();
    setOpen(false);
    const images = await openAndLoadImages();
    for (const { dataUrl, fileName } of images) {
      addThumbnail(dataUrl, fileName);
    }
  }, [addThumbnail]);

  const handleAddVideo = useCallback(() => {
    sounds.click();
    setOpen(false);
    onAddVideoClick();
  }, [onAddVideoClick]);

  const handleNewProject = useCallback(() => {
    sounds.click();
    setOpen(false);
    onNewProjectClick();
  }, [onNewProjectClick]);

  const trigger = (
    <DropdownMenuTrigger
      aria-label={triggerContent ? undefined : "Add"}
      className={cn(
        triggerContent
          ? buttonVariants({ variant: "ghost", size: "default" })
          : buttonVariants({ variant: "ghost", size: "icon-sm" }),
        triggerClassName
      )}
    >
      {triggerContent ?? <Plus className="size-4" />}
    </DropdownMenuTrigger>
  );

  return (
    <div className={className}>
      <DropdownMenu onOpenChange={setOpen} open={open}>
        {triggerContent ? (
          trigger
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>{trigger}</TooltipTrigger>
            <TooltipContent>Add</TooltipContent>
          </Tooltip>
        )}
        <DropdownMenuContent align="end" className="min-w-max" side="top">
          <DropdownMenuItem onClick={handleNewProject}>
            <LayoutTemplate className="size-4" />
            New Project
          </DropdownMenuItem>
          {onNewFolderClick && (
            <DropdownMenuItem
              onClick={() => {
                sounds.click();
                setOpen(false);
                onNewFolderClick();
              }}
            >
              <FolderPlus className="size-4" />
              New Folder
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={handleAddImage}>
            <Image className="size-4" />
            Add Image
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handleAddVideo}>
            <Video className="size-4" />
            Extract Video Frames
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              sounds.click();
              setOpen(false);
              openRecorder();
            }}
          >
            <CircleDot className="size-4 text-red-600 dark:text-red-400" />
            New Recording
          </DropdownMenuItem>
          <CaptureToolbarMenuItem onSelect={() => setOpen(false)} />
          <DropdownMenuItem
            onClick={() => {
              sounds.click();
              setOpen(false);
              importVideoFromDisk().catch(() => undefined);
            }}
          >
            <FileVideo className="size-4" />
            Import Video to Edit
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
