// A saved style: open it to see and change its parts, rename it in place,
// copy it, save it as a file or delete it.

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@repo/ui/collapsible";
import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerItem,
  DropDrawerSeparator,
  DropDrawerTrigger,
} from "@repo/ui/dropdrawer";
import { toast } from "@yusufceng1z/ding-react";
import {
  ChevronRight,
  Copy,
  Download,
  Ellipsis,
  Pencil,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { PresetNameForm } from "@/components/presets/preset-name-form";
import { runPresetTask } from "@/components/presets/run-preset-task";
import type { Preset } from "@/lib/presets/preset-collection";
import {
  click as playClick,
  dialogOpen as playDialogOpen,
  success as playSuccess,
} from "@/lib/sounds";
import { useEditStylesStore } from "@/studio/presets/edit-style/edit-style-store";
import type { EditStyle } from "@/studio/presets/edit-style/types";
import { StyleEditor } from "@/studio/references/components/style-editor";
import {
  PART_TITLES,
  partsOn,
} from "@/studio/references/components/style-words";
import { useStyleDraft } from "@/studio/references/components/use-style-draft";
import { joinWords } from "@/studio/references/findings";
import { copyStyle, saveStyleFile } from "@/studio/references/style-actions";

/** "Pace, captions and layout". */
const summaryOf = (style: EditStyle): string => {
  const [first, ...others] = partsOn(style).map((part) => PART_TITLES[part]);
  return first
    ? joinWords([first, ...others.map((title) => title.toLowerCase())])
    : "Every part is off";
};

interface StyleCardProps {
  preset: Preset<EditStyle>;
  open: boolean;
  /** The list cannot be written: the style can be read and exported only. */
  locked: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: () => void;
}

export const StyleCard = ({
  preset,
  open,
  locked,
  onOpenChange,
  onDelete,
}: StyleCardProps) => {
  const { id, name } = preset;
  const { style, change } = useStyleDraft(preset);
  const [renaming, setRenaming] = useState(false);

  const rename = async (next: string) => {
    const renamed =
      next === name ||
      (await runPresetTask(
        () => useEditStylesStore.getState().rename(id, next),
        "The style could not be renamed"
      ));
    if (renamed) {
      playClick();
      setRenaming(false);
    }
  };

  const copy = () =>
    runPresetTask(async () => {
      const made = await copyStyle(name, style);
      playSuccess();
      toast.success(`Saved "${made.name}"`);
    }, "The style could not be copied");

  const exportFile = () =>
    runPresetTask(async () => {
      const path = await saveStyleFile({ name, value: style });
      if (path) {
        playSuccess();
        toast.success("Style saved as a file", { description: path });
      }
    }, "The style could not be saved as a file");

  return (
    <Collapsible
      className="flex flex-col rounded-2xl border border-border bg-card p-3"
      onOpenChange={(next) => {
        playClick();
        onOpenChange(next);
      }}
      open={open}
      render={<section aria-label={name} />}
    >
      <header className="flex items-center gap-2">
        {renaming ? (
          <div className="min-w-0 flex-1">
            <PresetNameForm
              initialName={name}
              label={`New name for the style "${name}"`}
              onCancel={() => setRenaming(false)}
              onSubmit={(next) => {
                rename(next).catch(() => undefined);
              }}
              submitLabel="Rename"
            />
          </div>
        ) : (
          <CollapsibleTrigger className="group/style flex min-h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg py-1 pr-2 pl-1 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/30">
            <ChevronRight
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[panel-open]/style:rotate-90 motion-reduce:transition-none"
            />
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-semibold text-sm" title={name}>
                {name}
              </span>
              <span className="truncate text-muted-foreground text-xs">
                {summaryOf(style)}
              </span>
            </span>
          </CollapsibleTrigger>
        )}
        <DropDrawer>
          <DropDrawerTrigger
            aria-label={`More actions for "${name}"`}
            className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.07] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30"
            onClick={() => playClick()}
          >
            <Ellipsis className="size-4" />
          </DropDrawerTrigger>
          <DropDrawerContent align="end">
            <DropDrawerItem disabled={locked} onClick={() => setRenaming(true)}>
              <Pencil />
              Rename
            </DropDrawerItem>
            <DropDrawerItem
              disabled={locked}
              onClick={() => {
                copy().catch(() => undefined);
              }}
            >
              <Copy />
              Make a copy
            </DropDrawerItem>
            <DropDrawerItem
              onClick={() => {
                exportFile().catch(() => undefined);
              }}
            >
              <Download />
              Export
            </DropDrawerItem>
            <DropDrawerSeparator />
            <DropDrawerItem
              disabled={locked}
              onClick={() => {
                playDialogOpen();
                onDelete();
              }}
              variant="destructive"
            >
              <Trash2 />
              Delete
            </DropDrawerItem>
          </DropDrawerContent>
        </DropDrawer>
      </header>
      <CollapsibleContent>
        <StyleEditor locked={locked} onChange={change} style={style} />
      </CollapsibleContent>
    </Collapsible>
  );
};
