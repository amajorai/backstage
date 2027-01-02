// A collection of reference videos: fold it, rename it, drop videos on it,
// and make a style from it.

import { Button } from "@repo/ui/button";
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
import {
  ChevronRight,
  Ellipsis,
  Link,
  Pencil,
  Plus,
  Trash2,
  WandSparkles,
} from "lucide-react";
import { useState } from "react";
import {
  readSectionOpen,
  saveSectionOpen,
} from "@/components/collapsible-section";
import { PresetNameForm } from "@/components/presets/preset-name-form";
import { runPresetTask } from "@/components/presets/run-preset-task";
import { countLabel } from "@/lib/count-label";
import type { Preset } from "@/lib/presets/preset-collection";
import { click as playClick, dialogOpen as playDialogOpen } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import {
  dropVideos,
  pickVideos,
} from "@/studio/references/components/add-videos";
import { openAddLinks } from "@/studio/references/components/links-ui-store";
import { ReferenceRow } from "@/studio/references/components/reference-row";
import { useVideoDrop } from "@/studio/references/components/use-video-drop";
import { renameCollection } from "@/studio/references/reference-actions";
import type {
  ReferenceCollection,
  VideoReference,
} from "@/studio/references/types";

/** "3 videos, 2 read" while some are not ready yet. */
const summaryOf = (references: readonly VideoReference[]): string => {
  const ready = references.filter(({ status }) => status === "ready").length;
  const all = countLabel(references.length, "video");
  return ready === references.length ? all : `${all}, ${ready} read`;
};

interface CollectionCardProps {
  collection: Preset<ReferenceCollection>;
  locked: boolean;
  /** A style is being made. */
  busy: boolean;
  onMakeStyle: () => void;
  onDelete: () => void;
  onRemoveReference: (reference: VideoReference) => void;
}

export const CollectionCard = ({
  collection,
  locked,
  busy,
  onMakeStyle,
  onDelete,
  onRemoveReference,
}: CollectionCardProps) => {
  const { id, name } = collection;
  const { references } = collection.value;
  const sectionId = `reference-collection:${id}`;
  const [open, setOpen] = useState(() => readSectionOpen(sectionId, true));
  const [renaming, setRenaming] = useState(false);
  const { over, handlers } = useVideoDrop((files) => {
    dropVideos(id, files).catch(() => undefined);
  }, locked);
  const nothingRead = !references.some(
    ({ status, thumbnail }) => status === "ready" || thumbnail
  );

  const rename = async (next: string) => {
    const renamed =
      next === name ||
      (await runPresetTask(
        () => renameCollection(id, next),
        "The collection could not be renamed"
      ));
    if (renamed) {
      playClick();
      setRenaming(false);
    }
  };

  return (
    <Collapsible
      {...handlers}
      className={cn(
        "flex flex-col rounded-2xl border border-border bg-card p-3 transition-colors",
        over && "border-primary bg-primary/5"
      )}
      onOpenChange={(next) => {
        playClick();
        saveSectionOpen(sectionId, next);
        setOpen(next);
      }}
      open={open}
      render={<section aria-label={name} />}
    >
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {renaming ? (
          <div className="min-w-0 flex-1 basis-56">
            <PresetNameForm
              initialName={name}
              label={`New name for the collection "${name}"`}
              onCancel={() => setRenaming(false)}
              onSubmit={(next) => {
                rename(next).catch(() => undefined);
              }}
              submitLabel="Rename"
            />
          </div>
        ) : (
          <CollapsibleTrigger className="group/collection flex h-8 min-w-0 flex-1 basis-40 items-center gap-1.5 rounded-lg pr-2 pl-1 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/30">
            <ChevronRight
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[panel-open]/collection:rotate-90 motion-reduce:transition-none"
            />
            <span className="truncate font-semibold text-sm" title={name}>
              {name}
            </span>
            <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
              {summaryOf(references)}
            </span>
          </CollapsibleTrigger>
        )}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
          <Button
            disabled={locked}
            onClick={() => {
              playClick();
              pickVideos(id).catch(() => undefined);
            }}
            size="sm"
            variant="ghost"
          >
            <Plus />
            Add videos
          </Button>
          <Button
            disabled={locked}
            onClick={() => {
              playDialogOpen();
              openAddLinks(id);
            }}
            size="sm"
            variant="ghost"
          >
            <Link />
            Add links
          </Button>
          <Button
            disabled={nothingRead || busy}
            onClick={onMakeStyle}
            size="sm"
            title={
              nothingRead
                ? "Ready as soon as one of the videos was read"
                : "Make a style from the videos that were read"
            }
            variant="secondary"
          >
            <WandSparkles />
            Make style
          </Button>
          <DropDrawer>
            <DropDrawerTrigger
              aria-label={`More actions for "${name}"`}
              className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.07] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-50"
              disabled={locked}
              onClick={() => playClick()}
            >
              <Ellipsis className="size-4" />
            </DropDrawerTrigger>
            <DropDrawerContent align="end">
              <DropDrawerItem onClick={() => setRenaming(true)}>
                <Pencil />
                Rename
              </DropDrawerItem>
              <DropDrawerSeparator />
              <DropDrawerItem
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
        </div>
      </header>
      <CollapsibleContent className="h-[var(--collapsible-panel-height)] overflow-hidden transition-[height] duration-200 ease-out data-[ending-style]:h-0 data-[starting-style]:h-0 motion-reduce:transition-none">
        {references.length === 0 ? (
          <p className="px-2 pt-2 pb-1 text-[13px] text-muted-foreground">
            Drop videos here, or use Add videos or Add links.
          </p>
        ) : (
          <ul className="flex flex-col gap-0.5 pt-2">
            {references.map((reference) => (
              <ReferenceRow
                collectionId={id}
                key={reference.id}
                locked={locked}
                onRemove={() => onRemoveReference(reference)}
                reference={reference}
              />
            ))}
          </ul>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
};
