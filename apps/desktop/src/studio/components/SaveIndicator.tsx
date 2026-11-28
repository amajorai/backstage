import { Spinner } from "@repo/ui/spinner";
import { Check, CloudAlert, CloudUpload } from "lucide-react";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";

/** Autosave state next to the project name. A failed save can be retried. */
export const SaveIndicator = () => {
  const store = useVideoEditorStore();
  const saveState = useVideoEditor((state) => state.saveState);
  const saveError = useVideoEditor((state) => state.saveError);

  if (saveState === "error") {
    return (
      <button
        className="flex items-center gap-1 rounded-full px-2 py-1 text-destructive text-xs hover:bg-destructive/10"
        onClick={() => {
          store
            .getState()
            .save()
            .catch(() => undefined);
        }}
        title={saveError ?? "Saving failed"}
        type="button"
      >
        <CloudAlert aria-hidden="true" className="size-3.5" />
        Not saved, retry
      </button>
    );
  }

  return (
    <output
      aria-live="polite"
      className="flex select-none items-center gap-1 px-2 text-muted-foreground text-xs"
    >
      {saveState === "saving" && (
        <>
          <Spinner className="size-3.5" />
          Saving
        </>
      )}
      {saveState === "pending" && (
        <>
          <CloudUpload aria-hidden="true" className="size-3.5" />
          Unsaved changes
        </>
      )}
      {saveState === "saved" && (
        <>
          <Check aria-hidden="true" className="size-3.5" />
          Saved
        </>
      )}
    </output>
  );
};
