// The export dialog of the app: for one image, or for several at once.
import { lazy } from "react";
import type { AppExport } from "@/hooks/use-app-export";
import { peekEditorStore } from "@/stores/editor-store-registry";

const ExportDialog = lazy(() =>
  import("@/components/ExportDialog").then((m) => ({ default: m.ExportDialog }))
);

export function AppExportDialogs({ appExport }: { appExport: AppExport }) {
  const { close, fromTabId, many, one, removeWatermark } = appExport;
  return (
    <>
      {one && (
        <ExportDialog
          liveEditor={fromTabId ? peekEditorStore(fromTabId) : undefined}
          onClose={close}
          onRemoveWatermark={removeWatermark}
          thumbnail={one}
        />
      )}
      {many.length > 0 && (
        <ExportDialog
          onClose={close}
          onRemoveWatermark={removeWatermark}
          thumbnails={many}
        />
      )}
    </>
  );
}
