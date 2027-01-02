import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerItem,
  DropDrawerSeparator,
  DropDrawerTrigger,
} from "@repo/ui/dropdrawer";
import { useHoldMenu } from "@repo/ui/hooks/use-touch";
import { Ellipsis, Pencil, RefreshCw, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { PresetNameForm } from "@/components/presets/preset-name-form";
import type { Preset } from "@/lib/presets/preset-collection";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";

interface PresetRowProps<T> {
  preset: Preset<T>;
  kindLabel: string;
  swatch: ReactNode;
  description: string;
  renaming: boolean;
  /** No action can start (another one is running). */
  busy: boolean;
  /** The list cannot be changed (see `PresetsLock`). */
  locked: boolean;
  /** Applying needs something the editor does not have right now. */
  applyDisabled: boolean;
  /** Updating needs something the editor does not have right now. */
  updateDisabled: boolean;
  onApply: () => void;
  onStartRename: () => void;
  onRename: (name: string) => void;
  onCancelRename: () => void;
  onUpdate: () => void;
  onDelete: () => void;
}

/** One saved preset: click to apply, the menu renames, updates or deletes it. */
export const PresetRow = <T,>({
  preset,
  kindLabel,
  swatch,
  description,
  renaming,
  busy,
  locked,
  applyDisabled,
  updateDisabled,
  onApply,
  onStartRename,
  onRename,
  onCancelRename,
  onUpdate,
  onDelete,
}: PresetRowProps<T>) => {
  const hold = useHoldMenu();
  if (renaming) {
    return (
      <li className="flex items-center gap-2 px-1 py-1">
        <span aria-hidden="true" className="shrink-0">
          {swatch}
        </span>
        <div className="min-w-0 flex-1">
          <PresetNameForm
            disabled={busy}
            initialName={preset.name}
            label={`New name for the ${kindLabel} "${preset.name}"`}
            onCancel={onCancelRename}
            onSubmit={onRename}
            submitLabel="Rename"
          />
        </div>
      </li>
    );
  }

  return (
    <li
      className="group/preset flex pointer-coarse:select-none items-center gap-1 rounded-lg transition-colors hover:bg-foreground/[0.05]"
      {...hold}
    >
      <button
        aria-label={`Apply the ${kindLabel} "${preset.name}"`}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 py-1 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/30",
          "disabled:pointer-events-none disabled:opacity-50"
        )}
        disabled={busy || applyDisabled}
        onClick={onApply}
        title={`Apply "${preset.name}"`}
        type="button"
      >
        <span aria-hidden="true" className="shrink-0">
          {swatch}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium text-[13px]">
            {preset.name}
          </span>
          <span className="truncate text-muted-foreground text-xs">
            {description}
          </span>
        </span>
      </button>
      <DropDrawer>
        <DropDrawerTrigger
          aria-label={`More actions for "${preset.name}"`}
          className="mr-1 flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 pointer-coarse:opacity-100 outline-none transition-opacity hover:bg-foreground/[0.07] hover:text-foreground focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/30 disabled:pointer-events-none group-hover/preset:opacity-100 aria-expanded:opacity-100"
          disabled={busy}
          onClick={() => playClick()}
        >
          <Ellipsis className="size-4" />
        </DropDrawerTrigger>
        <DropDrawerContent align="end">
          <DropDrawerItem disabled={locked} onClick={onStartRename}>
            <Pencil />
            Rename
          </DropDrawerItem>
          <DropDrawerItem
            disabled={locked || updateDisabled}
            onClick={onUpdate}
          >
            <RefreshCw />
            Update from current
          </DropDrawerItem>
          <DropDrawerSeparator />
          <DropDrawerItem
            disabled={locked}
            onClick={onDelete}
            variant="destructive"
          >
            <Trash2 />
            Delete
          </DropDrawerItem>
        </DropDrawerContent>
      </DropDrawer>
    </li>
  );
};
