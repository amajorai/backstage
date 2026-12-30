import { buttonVariants } from "@repo/ui/button";
import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerItem,
  DropDrawerTrigger,
} from "@repo/ui/dropdrawer";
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
import { addImages } from "@/components/gallery/add-images";
import { reportNotAdded } from "@/components/gallery/report-not-added";
import { openAndLoadImages } from "@/lib/image-file-utils";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";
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

  const handleAddImage = useCallback(async () => {
    playClick();
    setOpen(false);
    const images = await openAndLoadImages();
    const { failed } = await addImages(
      images.map(({ dataUrl, fileName }) => ({
        name: fileName,
        load: () => dataUrl,
      }))
    );
    reportNotAdded(failed);
  }, []);

  const handleAddVideo = useCallback(() => {
    playClick();
    setOpen(false);
    onAddVideoClick();
  }, [onAddVideoClick]);

  const handleNewProject = useCallback(() => {
    playClick();
    setOpen(false);
    onNewProjectClick();
  }, [onNewProjectClick]);

  const trigger = (
    <DropDrawerTrigger
      aria-label={triggerContent ? undefined : "Add"}
      className={cn(
        triggerContent
          ? buttonVariants({ variant: "ghost", size: "default" })
          : buttonVariants({ variant: "ghost", size: "icon-sm" }),
        triggerClassName
      )}
    >
      {triggerContent ?? <Plus className="size-4" />}
    </DropDrawerTrigger>
  );

  return (
    <div className={className}>
      <DropDrawer onOpenChange={setOpen} open={open}>
        {triggerContent ? (
          trigger
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>{trigger}</TooltipTrigger>
            <TooltipContent>Add</TooltipContent>
          </Tooltip>
        )}
        <DropDrawerContent align="end" className="min-w-max" side="top">
          <DropDrawerItem onClick={handleNewProject}>
            <LayoutTemplate className="size-4" />
            New Project
          </DropDrawerItem>
          {onNewFolderClick && (
            <DropDrawerItem
              onClick={() => {
                playClick();
                setOpen(false);
                onNewFolderClick();
              }}
            >
              <FolderPlus className="size-4" />
              New Folder
            </DropDrawerItem>
          )}
          <DropDrawerItem onClick={handleAddImage}>
            <Image className="size-4" />
            Add Image
          </DropDrawerItem>
          <DropDrawerItem onClick={handleAddVideo}>
            <Video className="size-4" />
            Extract Video Frames
          </DropDrawerItem>
          <DropDrawerItem
            onClick={() => {
              playClick();
              setOpen(false);
              openRecorder();
            }}
          >
            <CircleDot className="size-4 text-red-600 dark:text-red-400" />
            New Recording
          </DropDrawerItem>
          <CaptureToolbarMenuItem onSelect={() => setOpen(false)} />
          <DropDrawerItem
            onClick={() => {
              playClick();
              setOpen(false);
              importVideoFromDisk().catch(() => undefined);
            }}
          >
            <FileVideo className="size-4" />
            Import Video to Edit
          </DropDrawerItem>
        </DropDrawerContent>
      </DropDrawer>
    </div>
  );
}
