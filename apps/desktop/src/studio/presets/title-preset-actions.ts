// Saving, updating and deleting the user's own title presets: the look of
// the selected title, shared by every project. Applying one (or a built-in
// design) is the editor's `applyTitleLook`, one undo step.

import type { Preset } from "@/lib/presets/preset-collection";
import { useTitleStylePresetsStore } from "@/studio/presets/studio-preset-stores";
import {
  captureTitleStyle,
  type TitleStyle,
} from "@/studio/presets/title-style";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";
import { selectedTitle } from "@/studio/stores/video-editor-tracks";

/** Why the current title style cannot be saved now, or null when it can. */
export const titleCaptureBlocked = (
  editor: VideoEditorStore
): string | null => {
  const { edit, selection } = editor.getState();
  return selectedTitle(edit, selection)
    ? null
    : "Select a title on the timeline to save its style";
};

const lookOfSelection = (editor: VideoEditorStore): TitleStyle => {
  const { edit, selection } = editor.getState();
  const title = selectedTitle(edit, selection);
  if (!title) {
    throw new Error("Select a title on the timeline first.");
  }
  return captureTitleStyle(title);
};

export const saveTitleStylePreset = (
  editor: VideoEditorStore,
  name: string
): Promise<Preset<TitleStyle>> =>
  useTitleStylePresetsStore.getState().add(name, lookOfSelection(editor));

/** Puts the selected title's look into a saved preset ("Update from current"). */
export const updateTitleStylePreset = async (
  editor: VideoEditorStore,
  presetId: string
): Promise<void> => {
  await useTitleStylePresetsStore
    .getState()
    .replaceValue(presetId, lookOfSelection(editor));
};

export const deleteTitleStylePreset = async (
  presetId: string
): Promise<void> => {
  await useTitleStylePresetsStore.getState().remove(presetId);
};
