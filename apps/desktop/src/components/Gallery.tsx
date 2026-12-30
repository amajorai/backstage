import { ContextMenu, ContextMenuTrigger } from "@repo/ui/context-menu";
import { toast } from "@yusufceng1z/ding-react";
import { ImagePlus } from "lucide-react";
import { lazy, Suspense, useCallback, useState } from "react";
import { type GridStateSnapshot, VirtuosoGrid } from "react-virtuoso";
import type { ViewMode } from "@/App";
import { DeferredColorBackgroundDialog } from "@/components/editor/deferred-color-background-dialog";
import { FolderColorDialog } from "@/components/gallery/FolderColorDialog";
import { GalleryEmptyState } from "@/components/gallery/GalleryEmptyState";
import { GalleryFolderBar } from "@/components/gallery/GalleryFolderBar";
import {
  type GalleryGridContext,
  galleryGridComponents,
} from "@/components/gallery/GalleryGridHeader";
import {
  GalleryContextMenuContent,
  type GalleryCreateActions,
} from "@/components/gallery/gallery-context-menu-content";
import { ThumbnailDialogs } from "@/components/gallery/ThumbnailDialogs";
import { useBackgroundActions } from "@/components/gallery/use-background-actions";
import { useFilteredThumbnails } from "@/components/gallery/use-filtered-thumbnails";
import { useFolderActions } from "@/components/gallery/use-folder-actions";
import { useGalleryFileDrop } from "@/components/gallery/use-gallery-file-drop";
import { useThumbnailDialog } from "@/components/gallery/use-thumbnail-dialog";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { SelectionBoxOverlay } from "@/components/shared/SelectionBoxOverlay";
import { ThumbnailGridItem } from "@/components/ThumbnailGridItem";
import { useCardsIntro } from "@/hooks/use-cards-intro";
import { useDragSelection } from "@/hooks/use-drag-selection";
import { GRID_COLUMNS } from "@/lib/grid-columns";
import { useAutoRenameQueue } from "@/stores/use-auto-rename-queue";
import { useFolderStore } from "@/stores/use-folder-store";
import {
  type ThumbnailItem,
  useGalleryStore,
} from "@/stores/use-gallery-store";
import { useGalleryUIStore } from "@/stores/use-gallery-ui-store";
import { useRecordingsStore } from "@/stores/use-recordings-store";
import { useSelectionStore } from "@/stores/use-selection-store";
import { RecordingsShelf } from "@/studio/components/recordings-shelf";

// Loaded the first time "Extract Video Frames" is opened. A static import here kept
// the whole video extractor in the startup bundle even though App.tsx
// already loads it on demand.
const VideoExtractor = lazy(() =>
  import("@/components/video-extractor").then((m) => ({
    default: m.VideoExtractor,
  }))
);

async function archiveThumbnail(thumbnail: ThumbnailItem) {
  if (await useGalleryStore.getState().archiveThumbnail(thumbnail.id)) {
    toast.success(`Archived "${thumbnail.name}"`);
  } else {
    toast.error(`Could not archive "${thumbnail.name}"`);
  }
}

async function queueAutoRename(thumbnail: ThumbnailItem) {
  useAutoRenameQueue
    .getState()
    .addToQueue([{ thumbnailId: thumbnail.id, name: thumbnail.name }]);
}

interface GalleryProps {
  viewMode: ViewMode;
  onThumbnailClick: (thumbnail: ThumbnailItem) => void;
  onExportClick: (thumbnail: ThumbnailItem) => void;
  onAddVideoClick: () => void;
  onNewProjectClick: () => void;
  onNewFolderClick: () => void;
}

export function Gallery({
  viewMode,
  onThumbnailClick,
  onExportClick,
  onNewProjectClick,
  onNewFolderClick,
}: GalleryProps) {
  const background = useBackgroundActions();
  const dialog = useThumbnailDialog();
  const fileDrop = useGalleryFileDrop();
  const [showVideoExtractor, setShowVideoExtractor] = useState(false);

  const isLoaded = useGalleryStore((s) => s.isLoaded);
  const folders = useFolderStore((s) => s.folders);
  // The recordings row pushes the grid below the folder bar by itself.
  const hasRecordings = useRecordingsStore((s) =>
    s.items.some((item) => item.deletedAt === null)
  );
  const isSelectionMode = useSelectionStore((s) => s.isSelectionMode);
  const gridSnapshot = useGalleryUIStore((s) => s.gridSnapshot);
  const searchQuery = useGalleryUIStore((s) => s.searchQuery);
  const selectedFolderId = useGalleryUIStore((s) => s.selectedFolderId);

  const { thumbnails, folderCounts, projects } = useFilteredThumbnails();
  const folderActions = useFolderActions(thumbnails);
  // The cards come in one after another the first time there are any.
  const cardsIntro = useCardsIntro(isLoaded && projects.length > 0);

  const create: GalleryCreateActions = {
    onNewProject: onNewProjectClick,
    onNewFolder: onNewFolderClick,
    onAddImage: fileDrop.handleAddImage,
    onUploadVideo: () => setShowVideoExtractor(true),
  };

  const {
    selectionBox,
    containerRef,
    scrollerRef,
    handleMouseDown,
    justEnteredSelectionMode,
  } = useDragSelection({
    dataAttribute: "data-thumbnail-id",
    isSelectionMode,
    onEnableSelectionMode: () =>
      useSelectionStore.getState().toggleSelectionMode(),
    onSelectionChange: (ids) => useSelectionStore.getState().selectAll(ids),
    onClearSelection: () => useSelectionStore.getState().clearSelection(),
  });

  const { processingId, handleRemoveBackground, setColorBgThumbnail } =
    background;
  const openDialog = dialog.open;
  const itemContent = useCallback(
    (index: number) => {
      const thumbnail = projects[index];
      if (!thumbnail) {
        return null;
      }
      return (
        <ThumbnailGridItem
          folders={folders}
          isProcessing={processingId === thumbnail.id}
          itemIndex={index}
          onAddColorBackground={setColorBgThumbnail}
          onArchive={archiveThumbnail}
          onAutoRename={queueAutoRename}
          onDelete={(t) => openDialog("delete", t)}
          onExportClick={onExportClick}
          onMoveToFolder={(t) => openDialog("move", t)}
          onNewFolderClick={onNewFolderClick}
          onRemoveBackground={handleRemoveBackground}
          onRename={(t) => openDialog("rename", t)}
          onThumbnailClick={(t) => {
            useGalleryUIStore.getState().setLastClickedIndex(index);
            onThumbnailClick(t);
          }}
          thumbnail={thumbnail}
        />
      );
    },
    [
      projects,
      folders,
      processingId,
      setColorBgThumbnail,
      openDialog,
      onExportClick,
      onNewFolderClick,
      handleRemoveBackground,
      onThumbnailClick,
    ]
  );

  if (!isLoaded) {
    return (
      // The project list reads from a local database and is usually ready in
      // a few frames, so the spinner only fades in when it is genuinely slow.
      <div className="flex flex-1 items-center justify-center">
        <div className="bs-delayed-spinner size-5 rounded-full border-2 border-muted-foreground/40 border-t-transparent" />
      </div>
    );
  }

  const hasFolders = folders.length > 0;
  const gridContext: GalleryGridContext = {
    hasFolders,
    hasRecordings,
    query: searchQuery,
  };

  return (
    <div
      className="relative flex flex-1 select-none flex-col overflow-hidden"
      onDragEnter={fileDrop.handleDragEnter}
      onDragLeave={fileDrop.handleDragLeave}
      onDragOver={fileDrop.handleDragOver}
      onDrop={fileDrop.handleFileDrop}
    >
      {fileDrop.isDraggingFiles && (
        <div className="pointer-events-none absolute inset-0 z-50 flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-primary border-dashed bg-background/80 backdrop-blur-sm">
          <ImagePlus className="size-10 text-primary" />
          <p className="font-medium text-primary text-sm">
            Drop images or videos to add to the gallery
          </p>
        </div>
      )}
      {hasFolders && (
        <GalleryFolderBar
          actions={folderActions.chip}
          folderCounts={folderCounts}
          folders={folders}
          totalCount={thumbnails.length}
        />
      )}

      {/* With projects the recordings row is the top of the grid's scroll
          area. Without any there is no grid, so it stands here. */}
      {projects.length === 0 && (
        <div className="bs-header-pad shrink-0">
          <RecordingsShelf
            className={hasFolders ? "mt-12" : undefined}
            query={searchQuery}
          />
        </div>
      )}

      <div className="relative flex-1 select-none overflow-hidden">
        <div className="bs-pane-top-fade pointer-events-none absolute top-0 right-0 left-0 z-10 h-4 bg-gradient-to-b from-(--bs-floor) to-transparent" />
        <div className="pointer-events-none absolute right-0 bottom-0 left-0 z-10 h-24 bg-gradient-to-t from-(--bs-floor) to-transparent" />
        <ContextMenu>
          <ContextMenuTrigger className="h-full">
            <div
              className="h-full w-full overflow-hidden"
              onClick={(e) => {
                if (justEnteredSelectionMode.current) {
                  justEnteredSelectionMode.current = false;
                  return;
                }
                if (
                  isSelectionMode &&
                  !(e.target as HTMLElement).closest("[data-thumbnail-id]")
                ) {
                  useSelectionStore.getState().exitSelectionMode();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
              }}
              onMouseDown={handleMouseDown}
              ref={containerRef}
            >
              <SelectionBoxOverlay box={selectionBox} />

              <div
                className="bs-gallery-grid mt-0 h-full"
                data-cards-intro={cardsIntro ? "true" : undefined}
              >
                {projects.length === 0 ? (
                  <GalleryEmptyState
                    create={create}
                    folder={
                      folders.find((f) => f.id === selectedFolderId) ?? null
                    }
                    gridClassName={GRID_COLUMNS[viewMode]}
                    searching={searchQuery.trim() !== ""}
                  />
                ) : (
                  <VirtuosoGrid
                    components={galleryGridComponents}
                    context={gridContext}
                    itemContent={itemContent}
                    listClassName={GRID_COLUMNS[viewMode]}
                    overscan={600}
                    restoreStateFrom={gridSnapshot}
                    scrollerRef={(ref) => {
                      scrollerRef.current = ref as HTMLDivElement;
                    }}
                    stateChanged={(state: GridStateSnapshot) =>
                      useGalleryUIStore.getState().setGridSnapshot(state)
                    }
                    style={{ height: "100%", width: "100%" }}
                    totalCount={projects.length}
                  />
                )}
              </div>
            </div>
          </ContextMenuTrigger>
          <GalleryContextMenuContent
            create={create}
            visibleIds={projects.map((t) => t.id)}
          />
        </ContextMenu>
      </div>

      {showVideoExtractor && (
        <Suspense fallback={null}>
          <VideoExtractor onClose={() => setShowVideoExtractor(false)} />
        </Suspense>
      )}

      <DeferredColorBackgroundDialog
        isProcessing={false}
        onConfirm={background.handleConfirmColorBg}
        onOpenChange={(open) => {
          if (!open) {
            setColorBgThumbnail(null);
          }
        }}
        open={background.colorBgThumbnail !== null}
      />

      <ThumbnailDialogs
        dialog={dialog}
        folders={folders}
        moveThumbnails={folderActions.moveThumbnails}
      />

      <ConfirmDialog
        confirmLabel="Delete"
        description="Projects inside will be moved out of the folder, not deleted."
        onConfirm={folderActions.confirmDelete}
        onOpenChange={(open) => !open && folderActions.setDeleteTarget(null)}
        open={folderActions.deleteTarget !== null}
        title="Delete Folder?"
        tone="destructive-soft"
      />

      <FolderColorDialog
        folder={folderActions.colorTarget}
        onClose={() => folderActions.setColorTarget(null)}
      />
    </div>
  );
}
