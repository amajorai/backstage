import { ContextMenuContent } from "@repo/ui/context-menu";
import {
  CheckSquare,
  FolderPlus,
  ImagePlus,
  LayoutTemplate,
  MonitorPlay,
  SquareDashedMousePointer,
} from "lucide-react";
import { ContextMenuGroups } from "@/components/shared/ContextMenuGroups";
import { select as playSelect } from "@/lib/sounds";
import { useSelectionStore } from "@/stores/use-selection-store";

/** Ways to add content to the gallery, shared by its menu and empty state. */
export interface GalleryCreateActions {
  onNewProject: () => void;
  onNewFolder: () => void;
  onAddImage: () => void;
  onUploadVideo: () => void;
}

/** Right-click menu on the empty area of the gallery grid. */
export function GalleryContextMenuContent({
  create,
  visibleIds,
}: {
  create: GalleryCreateActions;
  /** Ids of the thumbnails in the grid, for Select All. */
  visibleIds: string[];
}) {
  const isSelectionMode = useSelectionStore((s) => s.isSelectionMode);
  const selection = useSelectionStore.getState();

  return (
    <ContextMenuContent>
      <ContextMenuGroups
        groups={[
          [
            {
              label: "New Project",
              icon: LayoutTemplate,
              run: create.onNewProject,
            },
            { label: "New Folder", icon: FolderPlus, run: create.onNewFolder },
          ],
          [
            { label: "Add Image", icon: ImagePlus, run: create.onAddImage },
            {
              label: "Extract Video Frames",
              icon: MonitorPlay,
              run: create.onUploadVideo,
            },
          ],
          [
            {
              label: "Select All",
              icon: CheckSquare,
              sound: playSelect,
              run: () => {
                // Only switch selection mode on; toggling while it was already
                // on used to turn it off and drop the selection.
                if (!isSelectionMode) {
                  selection.toggleSelectionMode();
                }
                selection.selectAll(visibleIds);
              },
            },
            {
              label: isSelectionMode
                ? "Exit Selection Mode"
                : "Enter Selection Mode",
              icon: SquareDashedMousePointer,
              run: isSelectionMode
                ? selection.exitSelectionMode
                : selection.toggleSelectionMode,
            },
          ],
        ]}
      />
    </ContextMenuContent>
  );
}
