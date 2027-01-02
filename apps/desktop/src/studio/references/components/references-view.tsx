// The collections of reference videos, newest first.

import { Clapperboard, Plus } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/gallery/EmptyState";
import { PresetNameForm } from "@/components/presets/preset-name-form";
import { runPresetTask } from "@/components/presets/run-preset-task";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { nextPresetName, type Preset } from "@/lib/presets/preset-collection";
import { success as playSuccess } from "@/lib/sounds";
import { pickVideos } from "@/studio/references/components/add-videos";
import { CollectionCard } from "@/studio/references/components/collection-card";
import { LinksNote } from "@/studio/references/components/links-note";
import {
  LockNote,
  ToolsMissingNote,
} from "@/studio/references/components/page-notes";
import { makeStyle } from "@/studio/references/make-style";
import {
  COLLECTION_NAME_BASE,
  createCollection,
  deleteCollection,
  removeReference,
} from "@/studio/references/reference-actions";
import { useReferenceCollectionsStore } from "@/studio/references/references-store";
import type {
  ReferenceCollection,
  VideoReference,
} from "@/studio/references/types";

interface ReferencesViewProps {
  /** The name field for a new collection is open. */
  naming: boolean;
  onNamingEnd: () => void;
  onStyleMade: (styleId: string, name: string) => void;
}

type Removing =
  | { kind: "collection"; collection: Preset<ReferenceCollection> }
  | { kind: "reference"; collectionId: string; reference: VideoReference };

const removeText = (removing: Removing | null) => {
  if (removing?.kind === "collection") {
    return {
      title: `Delete "${removing.collection.name}"?`,
      description:
        "The collection and what was found in its videos are deleted. Your video files and the styles made from it stay. This cannot be undone.",
      confirm: "Delete",
    };
  }
  return {
    title: `Remove "${removing?.reference.title ?? ""}"?`,
    description:
      removing?.reference.source.type === "link"
        ? "The link and what was found in this video are deleted. The styles made from it stay."
        : "What was found in this video is deleted. Your video file and the styles made from it stay.",
    confirm: "Remove",
  };
};

const remove = (removing: Removing): Promise<boolean> =>
  removing.kind === "collection"
    ? runPresetTask(
        () => deleteCollection(removing.collection.id),
        "The collection could not be deleted"
      )
    : runPresetTask(
        () => removeReference(removing.collectionId, removing.reference.id),
        "The video could not be removed"
      );

export const ReferencesView = ({
  naming,
  onNamingEnd,
  onStyleMade,
}: ReferencesViewProps) => {
  const collections = useReferenceCollectionsStore((state) => state.presets);
  const lock = useReferenceCollectionsStore((state) => state.lock);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<Removing | null>(null);
  const text = removeText(removing);

  const create = async (name: string) => {
    setBusy(true);
    const created = await runPresetTask(async () => {
      await createCollection(name);
    }, "The collection could not be created");
    setBusy(false);
    if (created) {
      playSuccess();
      onNamingEnd();
    }
  };

  const make = async (collectionId: string) => {
    setBusy(true);
    await runPresetTask(async () => {
      const style = await makeStyle(collectionId);
      playSuccess();
      onStyleMade(style.id, style.name);
    }, "The style could not be made");
    setBusy(false);
  };

  return (
    <div className="flex flex-1 flex-col gap-3">
      <LockNote lock={lock} />
      <ToolsMissingNote />
      <LinksNote />
      {naming ? (
        <div className="rounded-2xl border border-border bg-card p-3">
          <PresetNameForm
            disabled={busy}
            initialName={nextPresetName(collections, COLLECTION_NAME_BASE)}
            label="Name of the new collection"
            onCancel={onNamingEnd}
            onSubmit={(name) => {
              create(name).catch(() => undefined);
            }}
            submitLabel="Create collection"
          />
        </div>
      ) : null}
      {collections.length === 0 && !naming ? (
        <EmptyState
          action={
            lock
              ? undefined
              : {
                  icon: <Plus className="size-4" />,
                  label: "Add videos",
                  onClick: () => {
                    pickVideos(null).catch(() => undefined);
                  },
                }
          }
          className="h-auto flex-1 py-16"
          description="Add videos whose editing you like: files, or links to YouTube. Backstage finds their cuts, captions, titles and layout, and makes a style you can apply to your own videos."
          descriptionClassName="mx-auto max-w-md text-balance"
          icon={<Clapperboard className="size-10" />}
          title="No reference videos yet"
        />
      ) : null}
      {[...collections].reverse().map((collection) => (
        <CollectionCard
          busy={busy}
          collection={collection}
          key={collection.id}
          locked={lock !== null}
          onDelete={() => setRemoving({ kind: "collection", collection })}
          onMakeStyle={() => {
            make(collection.id).catch(() => undefined);
          }}
          onRemoveReference={(reference) => {
            setRemoving({
              kind: "reference",
              collectionId: collection.id,
              reference,
            });
          }}
        />
      ))}
      <ConfirmDialog
        confirmLabel={text.confirm}
        description={text.description}
        onConfirm={() => {
          if (removing) {
            remove(removing).catch(() => undefined);
          }
          setRemoving(null);
        }}
        onOpenChange={(open) => {
          if (!open) {
            setRemoving(null);
          }
        }}
        open={removing !== null}
        title={text.title}
        tone="destructive-soft"
      />
    </div>
  );
};
