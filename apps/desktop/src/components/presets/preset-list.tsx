import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@repo/ui/alert-dialog";
import { Button } from "@repo/ui/button";
import { Plus } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { PresetNameForm } from "@/components/presets/preset-name-form";
import { PresetRow } from "@/components/presets/preset-row";
import { runPresetTask } from "@/components/presets/run-preset-task";
import type { PresetsLock } from "@/lib/presets/create-preset-store";
import { nextPresetName, type Preset } from "@/lib/presets/preset-collection";
import {
  click as playClick,
  delete_ as playDelete,
  dialogOpen as playDialogOpen,
  success as playSuccess,
} from "@/lib/sounds";

const LOCK_NOTES: Record<PresetsLock, string> = {
  newer:
    "Saved by a newer version of Backstage. You can apply them; update the app to change them.",
  unreadable:
    "Your saved presets could not be read. Restart Backstage to change them.",
};

export interface PresetListProps<T> {
  /** Heading above the list, for example "Layouts". */
  title: string;
  /** What one preset is called in labels, for example "layout". */
  kindLabel: string;
  /** Start of the suggested name of a new preset, for example "Layout". */
  nameBase: string;
  presets: Preset<T>[];
  loaded: boolean;
  lock: PresetsLock | null;
  renderSwatch: (value: T) => ReactNode;
  describe: (value: T) => string;
  /** Why saving or updating is not possible right now (null when it is). */
  captureBlocked?: string | null;
  /** Why applying is not possible right now (null when it is). */
  applyBlocked?: string | null;
  onApply: (preset: Preset<T>) => Promise<void> | void;
  onSave: (name: string) => Promise<void>;
  onUpdate: (preset: Preset<T>) => Promise<void>;
  onRename: (preset: Preset<T>, name: string) => Promise<void>;
  onDelete: (preset: Preset<T>) => Promise<void>;
}

/**
 * A short list of saved presets with a preview swatch each: click one to
 * apply it, save the current state as a new one, and rename, update or
 * delete from a row's menu.
 */
export const PresetList = <T,>({
  title,
  kindLabel,
  nameBase,
  presets,
  loaded,
  lock,
  renderSwatch,
  describe,
  captureBlocked = null,
  applyBlocked = null,
  onApply,
  onSave,
  onUpdate,
  onRename,
  onDelete,
}: PresetListProps<T>) => {
  const [saving, setSaving] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Preset<T> | null>(null);
  const [busy, setBusy] = useState(false);
  const headingId = useId();

  const run = async (
    task: () => Promise<void> | void,
    failureTitle: string
  ): Promise<boolean> => {
    setBusy(true);
    try {
      return await runPresetTask(task, failureTitle);
    } finally {
      setBusy(false);
    }
  };

  const save = async (name: string) => {
    const saved = await run(
      () => onSave(name),
      `The ${kindLabel} could not be saved`
    );
    if (saved) {
      playSuccess();
      setSaving(false);
    }
  };

  const rename = async (preset: Preset<T>, name: string) => {
    if (name === preset.name) {
      setRenamingId(null);
      return;
    }
    const renamed = await run(
      () => onRename(preset, name),
      `The ${kindLabel} could not be renamed`
    );
    if (renamed) {
      playClick();
      setRenamingId(null);
    }
  };

  const confirmDelete = async () => {
    const target = deleting;
    setDeleting(null);
    if (!target) {
      return;
    }
    const deleted = await run(
      () => onDelete(target),
      `The ${kindLabel} could not be deleted`
    );
    if (deleted) {
      playDelete();
    }
  };

  const locked = lock !== null;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <h4
          className="font-medium text-muted-foreground text-xs"
          id={headingId}
        >
          {title}
        </h4>
        {saving ? null : (
          <Button
            disabled={!loaded || locked || busy || captureBlocked !== null}
            onClick={() => {
              playClick();
              setSaving(true);
            }}
            size="xs"
            title={captureBlocked ?? `Save the current ${kindLabel}`}
            variant="ghost"
          >
            <Plus />
            Save current
          </Button>
        )}
      </div>
      {saving ? (
        <PresetNameForm
          disabled={busy}
          initialName={nextPresetName(presets, nameBase)}
          label={`Name of the new ${kindLabel}`}
          onCancel={() => setSaving(false)}
          onSubmit={(name) => {
            save(name).catch(() => undefined);
          }}
          submitLabel={`Save ${kindLabel}`}
        />
      ) : null}
      {lock ? (
        <p className="text-muted-foreground text-xs">{LOCK_NOTES[lock]}</p>
      ) : null}
      {loaded && presets.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          No saved {kindLabel}s yet.
        </p>
      ) : null}
      {applyBlocked && presets.length > 0 ? (
        <p className="text-muted-foreground text-xs">{applyBlocked}</p>
      ) : null}
      <ul aria-labelledby={headingId} className="flex flex-col gap-0.5">
        {presets.map((preset) => (
          <PresetRow
            applyDisabled={applyBlocked !== null}
            busy={busy}
            description={describe(preset.value)}
            key={preset.id}
            kindLabel={kindLabel}
            locked={locked}
            onApply={() => {
              run(
                () => onApply(preset),
                `"${preset.name}" could not be applied`
              ).catch(() => undefined);
            }}
            onCancelRename={() => setRenamingId(null)}
            onDelete={() => {
              playDialogOpen();
              setDeleting(preset);
            }}
            onRename={(name) => {
              rename(preset, name).catch(() => undefined);
            }}
            onStartRename={() => setRenamingId(preset.id)}
            onUpdate={() => {
              run(
                () => onUpdate(preset),
                `"${preset.name}" could not be updated`
              )
                .then((updated) => {
                  if (updated) {
                    playSuccess();
                  }
                })
                .catch(() => undefined);
            }}
            preset={preset}
            renaming={renamingId === preset.id}
            swatch={renderSwatch(preset.value)}
            updateDisabled={captureBlocked !== null}
          />
        ))}
      </ul>

      <AlertDialog
        onOpenChange={(open) => {
          if (!open) {
            setDeleting(null);
          }
        }}
        open={deleting !== null}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this {kindLabel}?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting
                ? `"${deleting.name}" is removed from your saved ${kindLabel}s in every project. Anything that already uses it keeps its look.`
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => playClick()}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                confirmDelete().catch(() => undefined);
              }}
              variant="destructive"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
