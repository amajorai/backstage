// biome-ignore-all lint/style/useFilenamingConvention: the desktop components are PascalCase files; renaming this one pulls its importers into an unrelated change
import { toast } from "@yusufceng1z/ding-react";
import { RotateCcw, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { RestorablePage } from "@/components/restorable/RestorablePage";
import type { RestorableMode } from "@/components/restorable/restorable-mode";
import { useRestorablePage } from "@/components/restorable/use-restorable-page";
import {
  ConfirmDialog,
  ConfirmDialogSet,
} from "@/components/shared/ConfirmDialog";
import { countLabel } from "@/lib/count-label";
import { daysSince, daysUntil } from "@/lib/day-count";
import { filterByName } from "@/lib/name-filter";
import { useGalleryStore } from "@/stores/use-gallery-store";
import {
  TRASH_RETENTION_MS,
  type TrashItem,
  useTrashStore,
} from "@/stores/use-trash-store";

const trashMode: RestorableMode<TrashItem> = {
  idAttribute: "data-trash-id",
  icon: Trash2,
  emptyTitle: "Trash is empty",
  emptyDescription: "Deleted items will appear here for 30 days",
  showNoResults: false,
  searchPlaceholder: "Search trash",
  history: "trash",
  selectAriaLabel: "Enter Selection Mode",
  viewModeKey: "view-mode:trash",
  subtitle: (item) => {
    const daysLeft = daysUntil(item.deletedAt + TRASH_RETENTION_MS);
    return (
      <>
        Deleted {countLabel(daysSince(item.deletedAt), "day")} ago •{" "}
        <span className={daysLeft <= 3 ? "text-destructive" : ""}>
          {countLabel(daysLeft, "day")} left
        </span>
      </>
    );
  },
  loadPreview: (id) => useTrashStore.getState().loadPreviewForId(id),
};

type TrashDialog = "restoreAll" | "emptyTrash" | "deleteSelected";

/** Restores trashed projects to the gallery. */
async function restoreToGallery(items: TrashItem[]) {
  for (const item of items) {
    await useGalleryStore.getState().restoreThumbnail(item);
  }
}

/** Says how a batch went. What failed is still in the trash. */
function report(done: string, count: number, wanted: number) {
  if (count > 0) {
    toast.success(`${done} ${countLabel(count, "item")}`);
  }
  if (count < wanted) {
    toast.error(
      `${countLabel(wanted - count, "item")} could not be moved or deleted. Close other programs that use the files and try again.`
    );
  }
}

interface TrashPageProps {
  onClose: () => void;
}

export function TrashPage({ onClose }: TrashPageProps) {
  const trashItems = useTrashStore((s) => s.trashItems);
  const isLoaded = useTrashStore((s) => s.isLoaded);
  const trash = useTrashStore.getState;
  const page = useRestorablePage(trashMode.viewModeKey);
  const { selectedIds, runBusy, exitSelectionMode } = page;
  const [dialog, setDialog] = useState<TrashDialog | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TrashItem | null>(null);
  const [deleteTargetOpen, setDeleteTargetOpen] = useState(false);

  const visibleItems = useMemo(
    () => filterByName(trashItems, page.searchQuery),
    [trashItems, page.searchQuery]
  );

  const restoreBatch = async (ids: string[]) => {
    const restored = await trash().restoreFromTrashBatch(ids);
    await restoreToGallery(restored);
    report("Restored", restored.length, ids.length);
  };

  const handleRestore = async (item: TrashItem) => {
    const restored = await trash().restoreFromTrash(item.id);
    if (restored) {
      await restoreToGallery([restored]);
      toast.success(`Restored "${item.name}"`);
    } else {
      report("Restored", 0, 1);
    }
  };

  const restoreSelected = () =>
    runBusy(async () => {
      await restoreBatch([...selectedIds]);
      exitSelectionMode();
    });

  const restoreAll = () =>
    runBusy(async () => {
      await restoreBatch(trashItems.map((item) => item.id));
      setDialog(null);
    });

  const deleteSelected = () =>
    runBusy(async () => {
      const ids = [...selectedIds];
      const deleted = await trash().deletePermanentlyBatch(ids);
      report("Permanently deleted", deleted, ids.length);
      setDialog(null);
      exitSelectionMode();
    });

  const emptyTrash = () =>
    runBusy(async () => {
      const wanted = trashItems.length;
      const deleted = await trash().emptyTrash();
      report("Permanently deleted", deleted, wanted);
      setDialog(null);
    });

  const deleteItem = async () => {
    if (deleteTarget) {
      const deleted = await trash().deletePermanently(deleteTarget.id);
      report("Permanently deleted", deleted, 1);
      setDeleteTargetOpen(false);
      setDeleteTarget(null);
    }
  };

  const count = trashItems.length;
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
        {
          label: "Empty Trash",
          icon: Trash2,
          tooltip: "Ctrl+Shift+D",
          destructive: true,
          onClick: () => setDialog("emptyTrash"),
          shortcut: { keys: ["D"], mod: true, shift: true },
        },
      ]}
      isLoaded={isLoaded}
      items={trashItems}
      mode={trashMode}
      onBack={onClose}
      onDelete={(item) => {
        setDeleteTarget(item);
        setDeleteTargetOpen(true);
      }}
      onRestore={handleRestore}
      page={page}
      selectionActions={[
        {
          label: "Restore",
          icon: RotateCcw,
          tooltip: "Ctrl+E",
          showsProgress: true,
          onClick: restoreSelected,
          shortcut: { keys: ["e"], mod: true, shift: false },
        },
        {
          label: "Delete",
          icon: Trash2,
          tooltip: "Delete or Backspace",
          destructive: true,
          onClick: () => setDialog("deleteSelected"),
          shortcut: { keys: ["Delete", "Backspace"] },
        },
      ]}
      visibleItems={visibleItems}
    >
      <ConfirmDialogSet
        dialogs={[
          {
            id: "restoreAll",
            title: "Restore everything",
            description: `This will restore all ${count} items back to your gallery.`,
            confirmLabel: "Restore All",
            busyLabel: "Restoring...",
            isProcessing: page.isProcessing,
            onConfirm: restoreAll,
          },
          {
            id: "emptyTrash",
            title: "Empty Trash",
            description: `This will permanently delete all ${count} items in the trash. This action cannot be undone.`,
            confirmLabel: "Empty Trash",
            busyLabel: "Emptying...",
            tone: "destructive",
            isProcessing: page.isProcessing,
            onConfirm: emptyTrash,
          },
          {
            id: "deleteSelected",
            title: `Permanently delete ${selected} items`,
            description: `This will permanently delete ${countLabel(selected, "selected item")}. This action cannot be undone.`,
            confirmLabel: "Delete Permanently",
            busyLabel: "Deleting...",
            tone: "destructive",
            isProcessing: page.isProcessing,
            onConfirm: deleteSelected,
          },
        ]}
        onClose={() => setDialog(null)}
        openId={dialog}
      />
      <ConfirmDialog
        confirmLabel="Delete Permanently"
        description={`"${deleteTarget?.name}" will be permanently deleted. This action cannot be undone.`}
        onConfirm={deleteItem}
        onOpenChange={setDeleteTargetOpen}
        open={deleteTargetOpen}
        title="Permanently Delete?"
        tone="destructive"
      />
    </RestorablePage>
  );
}
