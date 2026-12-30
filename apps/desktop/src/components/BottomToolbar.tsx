import { Button } from "@repo/ui/button";
import { Archive, Settings, Tag, Trash2 } from "lucide-react";
import { useRef } from "react";
import type { ViewMode } from "@/App";
import { DeferredColorBackgroundDialog } from "@/components/editor/deferred-color-background-dialog";
import { GallerySearchBar } from "@/components/gallery/GallerySearchBar";
import { useBulkActions } from "@/components/gallery/use-bulk-actions";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { TooltipButton } from "@/components/shared/TooltipButton";
import { AddMenu } from "@/components/toolbar/add-menu";
import { SelectionToolbar } from "@/components/toolbar/selection-toolbar";
import { SortMenu } from "@/components/toolbar/sort-menu";
import { ViewModeButtons } from "@/components/toolbar/view-mode-buttons";
import { useShortcuts } from "@/hooks/use-shortcuts";
import * as sounds from "@/lib/sounds";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { useGalleryUIStore } from "@/stores/use-gallery-ui-store";
import { useSelectionStore } from "@/stores/use-selection-store";
import { useTrashStore } from "@/stores/use-trash-store";

interface BottomToolbarProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  onAddVideoClick: () => void;
  onSettingsClick: () => void;
  onTrashClick: () => void;
  onNewProjectClick: () => void;
  onNewFolderClick: () => void;
  onExportSelected?: () => void;
  onArchiveClick?: () => void;
}

// Archive, Trash, sort and badges give way first when a split pane is narrow
// (Archive and Trash are also in the tab bar's + menu).
const NARROW_HIDDEN = "@max-[40rem]/toolbar:hidden";

export function BottomToolbar({
  viewMode,
  onViewModeChange,
  onAddVideoClick,
  onSettingsClick,
  onTrashClick,
  onNewProjectClick,
  onNewFolderClick,
  onExportSelected,
  onArchiveClick,
}: BottomToolbarProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  const bulk = useBulkActions();

  const isSelectionMode = useSelectionStore((s) => s.isSelectionMode);
  const selectedCount = useSelectionStore((s) => s.selectedIds.size);
  const trashCount = useTrashStore((s) => s.trashItems.length);
  const showFolderBadges = useAppSettingsStore((s) => s.showFolderBadges);
  const selection = useSelectionStore.getState();

  const hasSelection = selectedCount > 0;
  const focusSearch = () => {
    searchRef.current?.focus();
    searchRef.current?.select();
  };

  useShortcuts(
    [
      { keys: ["/"], plain: true, run: focusSearch },
      { keys: ["f"], mod: true, run: focusSearch },
      {
        keys: ["Delete", "Backspace"],
        when: hasSelection,
        run: () => bulk.setTrashDialogOpen(true),
      },
      { keys: ["d", "j"], mod: true, when: hasSelection, run: bulk.duplicate },
      {
        keys: ["b"],
        mod: true,
        when: hasSelection,
        run: bulk.removeBackground,
      },
      {
        keys: ["a"],
        mod: true,
        run: () => {
          if (!isSelectionMode) {
            selection.toggleSelectionMode();
          }
          selection.selectAll(useGalleryUIStore.getState().filteredIds);
        },
      },
      { keys: ["Escape"], when: hasSelection, run: selection.clearSelection },
      {
        keys: ["Escape"],
        when: !hasSelection && isSelectionMode,
        run: selection.exitSelectionMode,
      },
    ],
    { ignoreEditable: true }
  );

  const showDefaultToolbar = !(isSelectionMode && hasSelection);

  return (
    // Three real columns, so search stays centred but gives way when the
    // window is narrow. It used to be absolutely centred at a fixed width and
    // slid over the buttons beside it below roughly 900px.
    <header
      className={
        showDefaultToolbar
          ? "@container/toolbar grid h-11 grid-cols-[1fr_minmax(7rem,auto)_1fr] items-center gap-3"
          : "@container/toolbar flex h-11 items-center justify-between gap-3"
      }
    >
      {showDefaultToolbar ? (
        <div className="bs-island bs-island-pill flex h-11 items-center gap-1.5 justify-self-start whitespace-nowrap px-2">
          <ViewModeButtons
            onViewModeChange={onViewModeChange}
            viewMode={viewMode}
          />
          <div className={`flex ${NARROW_HIDDEN} items-center gap-2`}>
            <SortMenu />
          </div>
          <TooltipButton
            className={`${NARROW_HIDDEN} ${
              showFolderBadges ? "bg-muted-foreground/15" : ""
            }`}
            onClick={() =>
              useAppSettingsStore
                .getState()
                .setShowFolderBadges(!showFolderBadges)
            }
            size="icon-sm"
            tooltip={
              showFolderBadges ? "Hide folder badges" : "Show folder badges"
            }
            type="button"
            variant="ghost"
          >
            <Tag className="size-4" />
          </TooltipButton>
        </div>
      ) : (
        <SelectionToolbar
          isDuplicating={bulk.isDuplicating}
          onAddColorBackground={() => bulk.setColorDialogOpen(true)}
          onArchive={bulk.archive}
          onAutoRename={bulk.autoRename}
          onClearSelection={selection.clearSelection}
          onDelete={() => bulk.setTrashDialogOpen(true)}
          onDuplicate={bulk.duplicate}
          onExport={onExportSelected}
          onMoveToFolder={() =>
            useGalleryUIStore.getState().setBulkMoveFolderOpen(true)
          }
          onRemoveBackground={bulk.removeBackground}
          selectedCount={selectedCount}
        />
      )}

      {showDefaultToolbar && <GallerySearchBar inputRef={searchRef} />}

      <div className="bs-island bs-island-pill flex h-11 items-center gap-1.5 justify-self-end whitespace-nowrap px-2">
        <Button
          onClick={() => {
            sounds.click();
            selection.toggleSelectionMode();
          }}
          size="sm"
          variant={isSelectionMode ? "secondary" : "ghost"}
        >
          {isSelectionMode ? "Cancel" : "Select"}
        </Button>

        {showDefaultToolbar && (
          <>
            {onArchiveClick && (
              <TooltipButton
                aria-label="Archive"
                className={NARROW_HIDDEN}
                onClick={onArchiveClick}
                size="icon-sm"
                tooltip="Archive"
                variant="ghost"
              >
                <Archive className="size-4" />
              </TooltipButton>
            )}
            <TooltipButton
              aria-label="Trash"
              className={`relative ${NARROW_HIDDEN}`}
              onClick={onTrashClick}
              size="icon-sm"
              tooltip="Trash"
              variant="ghost"
            >
              <Trash2 className="size-4" />
              {trashCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-medium text-[10px] text-primary-foreground">
                  {trashCount > 99 ? "99+" : trashCount}
                </span>
              )}
            </TooltipButton>
            <TooltipButton
              aria-label="Settings"
              onClick={onSettingsClick}
              size="icon-sm"
              tooltip="Settings"
              variant="ghost"
            >
              <Settings className="size-4" />
            </TooltipButton>
            <AddMenu
              onAddVideoClick={onAddVideoClick}
              onNewFolderClick={onNewFolderClick}
              onNewProjectClick={onNewProjectClick}
            />
          </>
        )}
      </div>

      <DeferredColorBackgroundDialog
        isProcessing={false}
        onConfirm={(color) => {
          bulk.setColorDialogOpen(false);
          bulk.addColorBackground(color);
        }}
        onOpenChange={bulk.setColorDialogOpen}
        open={bulk.colorDialogOpen}
      />

      <ConfirmDialog
        busyLabel="Moving..."
        confirmLabel="Move to Trash"
        description="These items will be moved to trash. You can restore them within 30 days."
        isProcessing={bulk.isTrashing}
        onConfirm={bulk.moveToTrash}
        onOpenChange={bulk.setTrashDialogOpen}
        open={bulk.trashDialogOpen}
        title={`Move ${selectedCount} items to trash`}
        tone="destructive"
      />
    </header>
  );
}
