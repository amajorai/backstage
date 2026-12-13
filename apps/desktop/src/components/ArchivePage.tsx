// biome-ignore-all lint/style/useFilenamingConvention: the desktop components are PascalCase files; renaming this one pulls its importers into an unrelated change
import { toast } from "@yusufceng1z/ding-react";
import { Archive, FolderOpen, RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";
import { ArchiveFolderTabs } from "@/components/archive/ArchiveFolderTabs";
import { RestorablePage } from "@/components/restorable/RestorablePage";
import type { RestorableMode } from "@/components/restorable/restorable-mode";
import { useRestorablePage } from "@/components/restorable/use-restorable-page";
import { ConfirmDialogSet } from "@/components/shared/ConfirmDialog";
import { FolderPickerDialog } from "@/components/shared/FolderPickerDialog";
import { NameInputDialog } from "@/components/shared/NameInputDialog";
import { NewFolderDialog } from "@/components/shared/NewFolderDialog";
import { countLabel } from "@/lib/count-label";
import { relativeDayLabel } from "@/lib/day-count";
import { filterByName } from "@/lib/name-filter";
import {
  type ArchiveFolder,
  type ArchiveItem,
  useArchiveStore,
} from "@/stores/use-archive-store";
import { useGalleryStore } from "@/stores/use-gallery-store";

const archiveMode: RestorableMode<ArchiveItem> = {
  idAttribute: "data-archive-id",
  icon: Archive,
  emptyTitle: "Archive is empty",
  emptyDescription:
    "Archived projects will appear here. They stay hidden from your gallery until restored.",
  showNoResults: true,
  searchPlaceholder: "Search archive",
  viewModeKey: "view-mode:archive",
  subtitle: (item) => `Archived ${relativeDayLabel(item.archivedAt)}`,
  loadPreview: (id) => useArchiveStore.getState().loadPreviewForId(id),
};

type ArchiveDialog =
  | "restoreAll"
  | "restoreSelected"
  | "move"
  | "newFolder"
  | "renameFolder"
  | "deleteFolder";

/** Puts unarchived projects back in the gallery and reports how many. */
async function restoreToGallery(items: ArchiveItem[]) {
  for (const item of items) {
    await useGalleryStore.getState().restoreFromArchive(item);
  }
  toast.success(`Restored ${items.length} items`);
}

interface ArchivePageProps {
  onClose: () => void;
}

export function ArchivePage({ onClose }: ArchivePageProps) {
  const archiveItems = useArchiveStore((s) => s.archiveItems);
  const archiveFolders = useArchiveStore((s) => s.archiveFolders);
  const isLoaded = useArchiveStore((s) => s.isLoaded);
  const archive = useArchiveStore.getState;
  const page = useRestorablePage(archiveMode.viewModeKey);
  const { selectedIds, runBusy, exitSelectionMode } = page;
  const [dialog, setDialog] = useState<ArchiveDialog | null>(null);
  const [folderTarget, setFolderTarget] = useState<ArchiveFolder | null>(null);
  const [folderName, setFolderName] = useState("");
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);

  const visibleItems = useMemo(() => {
    const inFolder =
      selectedFolderId === null
        ? archiveItems
        : archiveItems.filter((a) => a.archiveFolderId === selectedFolderId);
    return filterByName(inFolder, page.searchQuery);
  }, [archiveItems, page.searchQuery, selectedFolderId]);

  const closeDialog = (open = false) => {
    if (!open) {
      setDialog(null);
    }
  };

  const handleRestore = async (item: ArchiveItem) => {
    const restored = await archive().unarchiveItem(item.id);
    if (restored) {
      await useGalleryStore.getState().restoreFromArchive(restored);
      toast.success(`Restored "${item.name}"`);
    }
  };

  const restoreSelected = () =>
    runBusy(async () => {
      await restoreToGallery(
        await archive().unarchiveItemsBatch([...selectedIds])
      );
      setDialog(null);
      exitSelectionMode();
    });

  const restoreAll = () =>
    runBusy(async () => {
      await restoreToGallery(await archive().unarchiveAll());
      setDialog(null);
    });

  const moveSelected = async (folderId: string | null) => {
    const ids = [...selectedIds];
    await archive().moveItemsBatchToArchiveFolder(ids, folderId);
    toast.success(`Moved ${ids.length} items`);
    setDialog(null);
    exitSelectionMode();
  };

  const renameFolder = async (name: string) => {
    if (folderTarget) {
      await archive().renameArchiveFolder(folderTarget.id, name);
      toast.success("Folder renamed");
      setDialog(null);
    }
  };

  const deleteFolder = async () => {
    if (folderTarget) {
      await archive().deleteArchiveFolder(folderTarget.id);
      if (selectedFolderId === folderTarget.id) {
        setSelectedFolderId(null);
      }
      toast.success(`Folder "${folderTarget.name}" deleted`);
      setDialog(null);
    }
  };

  const selected = selectedIds.size;

  return (
    <RestorablePage
      actions={[
        {
          label: "Restore All",
          icon: RotateCcw,
          tooltip: "Ctrl+Shift+E",
          onClick: () => setDialog("restoreAll"),
          shortcut: { keys: ["E"], mod: true, shift: true },
        },
      ]}
      isLoaded={isLoaded}
      items={archiveItems}
      mode={archiveMode}
      navExtras={
        <ArchiveFolderTabs
          folders={archiveFolders}
          onCreate={() => setDialog("newFolder")}
          onDelete={(folder) => {
            setFolderTarget(folder);
            setDialog("deleteFolder");
          }}
          onRename={(folder) => {
            setFolderTarget(folder);
            setFolderName(folder.name);
            setDialog("renameFolder");
          }}
          onSelect={setSelectedFolderId}
          selectedFolderId={selectedFolderId}
        />
      }
      onBack={onClose}
      onRestore={handleRestore}
      page={page}
      selectionActions={[
        {
          label: "Restore",
          icon: RotateCcw,
          tooltip: "Ctrl+E",
          showsProgress: true,
          onClick: () => setDialog("restoreSelected"),
          shortcut: { keys: ["e"], mod: true, shift: false },
        },
        {
          label: "Move to Folder",
          icon: FolderOpen,
          tooltip: "Move selected to archive folder",
          onClick: () => setDialog("move"),
        },
      ]}
      visibleItems={visibleItems}
    >
      <ConfirmDialogSet
        dialogs={[
          {
            id: "restoreAll",
            title: "Restore everything",
            description: `This will restore all ${countLabel(archiveItems.length, "archived item")} back to your gallery.`,
            confirmLabel: "Restore All",
            busyLabel: "Restoring...",
            isProcessing: page.isProcessing,
            onConfirm: restoreAll,
          },
          {
            id: "restoreSelected",
            title: `Restore ${countLabel(selected, "item")}`,
            description: `Selected ${selected === 1 ? "item" : "items"} will be restored to your gallery.`,
            confirmLabel: "Restore",
            busyLabel: "Restoring...",
            isProcessing: page.isProcessing,
            onConfirm: restoreSelected,
          },
          {
            id: "deleteFolder",
            title: "Delete Archive Folder",
            description: `Delete folder "${folderTarget?.name}"? Items inside will become unfiled but remain in archive.`,
            confirmLabel: "Delete Folder",
            tone: "destructive",
            onConfirm: deleteFolder,
          },
        ]}
        onClose={() => setDialog(null)}
        openId={dialog}
      />
      <FolderPickerDialog
        onOpenChange={closeDialog}
        onPick={moveSelected}
        open={dialog === "move"}
        options={[
          { id: null, label: "No folder (unfiled)" },
          ...archiveFolders.map((f) => ({
            id: f.id,
            label: f.name,
            color: f.color,
          })),
        ]}
        title="Move to Archive Folder"
      />
      <NewFolderDialog
        onCreate={(name, color) => archive().createArchiveFolder(name, color)}
        onOpenChange={closeDialog}
        open={dialog === "newFolder"}
        title="New Archive Folder"
      />
      <NameInputDialog
        autoFocus
        onOpenChange={closeDialog}
        onSubmit={renameFolder}
        onValueChange={setFolderName}
        open={dialog === "renameFolder"}
        submitLabel="Rename"
        title="Rename Folder"
        value={folderName}
      />
    </RestorablePage>
  );
}
