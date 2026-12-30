// Which images the export dialog is open for.
import { useState } from "react";
import {
  type ThumbnailItem,
  useGalleryStore,
} from "@/stores/use-gallery-store";
import { useLicenseStore } from "@/stores/use-license-store";
import { useSelectionStore } from "@/stores/use-selection-store";

export type AppExport = ReturnType<typeof useAppExport>;

export function useAppExport() {
  const openLicenseGate = useLicenseStore((s) => s.openLicenseGate);
  const [exportingThumbnail, setExportingThumbnail] =
    useState<ThumbnailItem | null>(null);
  // The image tab whose live editor the single export reads, if any
  const [exportingFromTabId, setExportingFromTabId] = useState<string | null>(
    null
  );
  const [exportingThumbnails, setExportingThumbnails] = useState<
    ThumbnailItem[]
  >([]);

  // Export is free for everyone: the dialog opens straight away, and without
  // a license the files carry the watermark.
  // `fromTabId` is the image tab that asked, so the export uses its live
  // (maybe unsaved) work instead of what is on disk.
  const exportOne = (
    thumbnail: ThumbnailItem,
    fromTabId: string | null = null
  ) => {
    setExportingFromTabId(fromTabId);
    setExportingThumbnail(thumbnail);
  };

  const exportMany = (items: ThumbnailItem[]) => {
    setExportingThumbnails(items);
  };

  // "Remove watermark" in the export dialog: show the activation page, then
  // reopen the same export, activated or not.
  const removeWatermark = () => {
    const single = exportingThumbnail;
    const fromTabId = exportingFromTabId;
    const multi = exportingThumbnails;
    setExportingThumbnail(null);
    setExportingFromTabId(null);
    setExportingThumbnails([]);
    openLicenseGate(() => {
      if (single) {
        exportOne(single, fromTabId);
      } else if (multi.length > 0) {
        exportMany(multi);
      }
    });
  };

  const exportSelected = () => {
    const { selectedIds } = useSelectionStore.getState();
    const { thumbnails: allThumbnails } = useGalleryStore.getState();
    const selected = allThumbnails.filter((t) => selectedIds.has(t.id));
    if (selected.length === 1) {
      exportOne(selected[0]);
    } else if (selected.length > 1) {
      exportMany(selected);
    }
  };

  const close = () => {
    setExportingThumbnail(null);
    setExportingFromTabId(null);
    setExportingThumbnails([]);
  };

  return {
    close,
    exportMany,
    exportOne,
    exportSelected,
    fromTabId: exportingFromTabId,
    many: exportingThumbnails,
    one: exportingThumbnail,
    removeWatermark,
  };
}
