// The saved styles, newest first. One is open at a time.

import { FileUp, SwatchBook } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/gallery/EmptyState";
import { runPresetTask } from "@/components/presets/run-preset-task";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import type { Preset } from "@/lib/presets/preset-collection";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { useEditStylesStore } from "@/studio/presets/edit-style/edit-style-store";
import type { EditStyle } from "@/studio/presets/edit-style/types";
import { LockNote } from "@/studio/references/components/page-notes";
import { StyleCard } from "@/studio/references/components/style-card";

interface StylesViewProps {
  openId: string | null;
  onOpen: (styleId: string | null) => void;
  onImport: () => void;
}

export const StylesView = ({ openId, onOpen, onImport }: StylesViewProps) => {
  const styles = useEditStylesStore((state) => state.presets);
  const lock = useEditStylesStore((state) => state.lock);
  const [deleting, setDeleting] = useState<Preset<EditStyle> | null>(null);

  const remove = ({ id }: Preset<EditStyle>) =>
    runPresetTask(async () => {
      await useEditStylesStore.getState().remove(id);
      const settings = useAppSettingsStore.getState();
      if (settings.defaultEditStyleId === id) {
        await settings.setDefaultEditStyleId(null);
      }
    }, "The style could not be deleted");

  return (
    <div className="flex flex-1 flex-col gap-3">
      <LockNote lock={lock} />
      {styles.length === 0 ? (
        <EmptyState
          action={
            lock
              ? undefined
              : {
                  icon: <FileUp className="size-4" />,
                  label: "Import a style",
                  onClick: onImport,
                }
          }
          className="h-auto flex-1 py-16"
          description="Press Make style on a collection of reference videos, or import a style file."
          descriptionClassName="mx-auto max-w-md text-balance"
          icon={<SwatchBook className="size-10" />}
          title="No styles yet"
        />
      ) : null}
      {[...styles].reverse().map((preset) => (
        <StyleCard
          key={preset.id}
          locked={lock !== null}
          onDelete={() => setDeleting(preset)}
          onOpenChange={(open) => onOpen(open ? preset.id : null)}
          open={preset.id === openId}
          preset={preset}
        />
      ))}
      <ConfirmDialog
        confirmLabel="Delete"
        description="Videos it was applied to stay as they are. This cannot be undone."
        onConfirm={() => {
          if (deleting) {
            remove(deleting).catch(() => undefined);
          }
          setDeleting(null);
        }}
        onOpenChange={(open) => {
          if (!open) {
            setDeleting(null);
          }
        }}
        open={deleting !== null}
        title={`Delete "${deleting?.name ?? ""}"?`}
        tone="destructive-soft"
      />
    </div>
  );
};
