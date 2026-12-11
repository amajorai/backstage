// The Titles part of the inspector. With a title selected: its words, the
// designs to restyle it with, every style and motion setting, and its saved
// presets. Otherwise: the designs to add a title with and the saved presets.

import { Button } from "@repo/ui/button";
import { Textarea } from "@repo/ui/textarea";
import { Scissors, Trash2 } from "lucide-react";
import { useEffect, useId } from "react";
import { PresetList } from "@/components/presets/preset-list";
import { click as playClick, delete_ as playDelete } from "@/lib/sounds";
import { InspectorSection } from "@/studio/components/InspectorSection";
import { TitleMotionFields } from "@/studio/components/title-motion-fields";
import { TitlePresetGallery } from "@/studio/components/title-preset-gallery";
import {
  TitleDecorFields,
  TitleTextFields,
} from "@/studio/components/title-style-fields";
import { TitleSwatch } from "@/studio/components/title-swatch";
import { useHistoryTransaction } from "@/studio/components/use-history-transaction";
import { findItem } from "@/studio/lib/editing/tracks";
import { formatTime } from "@/studio/lib/format";
import { useTitleStylePresetsStore } from "@/studio/presets/studio-preset-stores";
import {
  deleteTitleStylePreset,
  saveTitleStylePreset,
  titleCaptureBlocked,
  updateTitleStylePreset,
} from "@/studio/presets/title-preset-actions";
import { describeTitleStyle } from "@/studio/presets/title-style";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";
import { selectedTitle } from "@/studio/stores/video-editor-tracks";
import type { TextItem, TextStyle } from "@/studio/types";

const SavedTitlePresets = () => {
  const editor = useVideoEditorStore();
  const presets = useTitleStylePresetsStore();
  // Read so the list re-renders when a title is selected or let go.
  useVideoEditor((state) => state.selection);
  useVideoEditor((state) => state.edit);

  useEffect(() => {
    presets.load().catch(() => undefined);
  }, [presets.load]);

  return (
    <PresetList
      applyBlocked={null}
      captureBlocked={titleCaptureBlocked(editor)}
      describe={describeTitleStyle}
      kindLabel="title preset"
      loaded={presets.loaded}
      lock={presets.lock}
      nameBase="Title"
      onApply={(preset) => {
        editor.getState().applyTitleLook(preset.value);
        playClick();
      }}
      onDelete={(preset) => deleteTitleStylePreset(preset.id)}
      onRename={(preset, name) => presets.rename(preset.id, name)}
      onSave={async (name) => {
        await saveTitleStylePreset(editor, name);
      }}
      onUpdate={(preset) => updateTitleStylePreset(editor, preset.id)}
      presets={presets.presets}
      renderSwatch={(look) => <TitleSwatch look={look} />}
      title="Saved title presets"
    />
  );
};

const TitleText = ({ item }: { item: TextItem }) => {
  const store = useVideoEditorStore();
  const textId = useId();
  const { start, finish } = useHistoryTransaction("Edit title text");
  return (
    <div className="flex flex-col gap-1">
      <label className="text-muted-foreground text-xs" htmlFor={textId}>
        Text (Enter starts a new line)
      </label>
      <Textarea
        className="resize-y text-sm"
        id={textId}
        onBlur={finish}
        onChange={(event) => {
          const content = event.target.value;
          start();
          store.getState().updateTitle(
            item.id,
            (current) => ({
              ...current,
              text: { ...current.text, content },
            }),
            "Edit title text"
          );
        }}
        onFocus={start}
        rows={3}
        value={item.text.content}
      />
    </div>
  );
};

const SelectedTitle = ({
  item,
  locked,
}: {
  item: TextItem;
  locked: boolean;
}) => {
  const store = useVideoEditorStore();
  const state = store.getState();
  const patchStyle = (patch: Partial<TextStyle>, label: string) =>
    state.updateTitle(
      item.id,
      (current) => ({ ...current, text: { ...current.text, ...patch } }),
      label
    );
  return (
    <InspectorSection
      actions={
        <div className="flex gap-1">
          <Button
            aria-label="Split title at playhead"
            disabled={locked}
            onClick={() => {
              playClick();
              state.splitTrackItem(item.id);
            }}
            size="icon-xs"
            title="Split title at playhead (S)"
            variant="ghost"
          >
            <Scissors />
          </Button>
          <Button
            aria-label="Delete title"
            disabled={locked}
            onClick={() => {
              playDelete();
              state.removeTrackItem(item.id);
            }}
            size="icon-xs"
            title="Delete title (Delete)"
            variant="destructive"
          >
            <Trash2 />
          </Button>
        </div>
      }
      title="Title"
    >
      <p className="text-muted-foreground text-xs">
        {formatTime(item.start)} to {formatTime(item.start + item.durationMs)}
        {locked ? ". Its lane is locked: unlock it to make changes." : "."}
      </p>
      <fieldset
        className="flex min-w-0 flex-col gap-4"
        data-title-inspector={item.id}
        disabled={locked}
      >
        <TitleText item={item} />
        <div className="flex flex-col gap-2">
          <p className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
            Designs
          </p>
          <TitlePresetGallery
            onPick={(look) => {
              playClick();
              state.applyTitleLook(look);
            }}
            verb="Apply"
          />
        </div>
        <TitleTextFields onChange={patchStyle} style={item.text} />
        <TitleDecorFields onChange={patchStyle} style={item.text} />
        <TitleMotionFields
          item={item}
          onChange={(recipe, label) =>
            state.updateTitle(item.id, recipe, label)
          }
        />
      </fieldset>
      <SavedTitlePresets />
    </InspectorSection>
  );
};

/** Title settings for the selected title; the designs to add one otherwise. */
export const TitleSection = () => {
  const store = useVideoEditorStore();
  const edit = useVideoEditor((state) => state.edit);
  const selection = useVideoEditor((state) => state.selection);
  const item = selectedTitle(edit, selection);

  if (item) {
    const locked = Boolean(findItem(edit, item.id)?.track.locked);
    return <SelectedTitle item={item} key={item.id} locked={locked} />;
  }

  return (
    <InspectorSection title="Titles">
      <p className="text-muted-foreground text-xs">
        Pick a design to add a title at the playhead, or press T. Select a title
        on the timeline to change it.
      </p>
      <TitlePresetGallery
        onPick={(look) => {
          playClick();
          store.getState().addTitle(look);
        }}
        verb="Add"
      />
      <SavedTitlePresets />
    </InspectorSection>
  );
};
