// Saving, updating, deleting and applying the video editor's presets. An
// apply is one `applyEdit`, so it is one undo step on whichever edit engine
// the editor runs on (solo or a shared session).

import type { Preset } from "@/lib/presets/preset-collection";
import {
  applyCaptionStyle,
  type CaptionStyle,
  captureCaptionStyle,
} from "@/studio/presets/caption-style";
import {
  applyLayoutLook,
  captureLayoutLook,
  type LayoutLook,
  withBackground,
} from "@/studio/presets/layout-look";
import {
  importPresetImage,
  removePresetImage,
  storePresetImage,
} from "@/studio/presets/preset-images";
import {
  useCaptionStylePresetsStore,
  useLayoutPresetsStore,
} from "@/studio/presets/studio-preset-stores";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";

export const APPLY_LAYOUT_LABEL = "Apply layout preset";
export const APPLY_CAPTION_STYLE_LABEL = "Apply caption style";

const imageOf = (look: LayoutLook): string | null =>
  look.frame.background.type === "image" ? look.frame.background.path : null;

const forgetImage = async (look: LayoutLook): Promise<void> => {
  const image = imageOf(look);
  if (image) {
    await removePresetImage(image);
  }
};

/** The editor's look, with its background image copied for the preset. */
const lookForPreset = async (editor: VideoEditorStore): Promise<LayoutLook> => {
  const { edit, projectDir } = editor.getState();
  const look = captureLayoutLook(edit);
  const { background } = look.frame;
  if (background.type !== "image") {
    return look;
  }
  const path = await storePresetImage(projectDir, background.path);
  return withBackground(look, { ...background, path });
};

export const saveLayoutPreset = async (
  editor: VideoEditorStore,
  name: string
): Promise<Preset<LayoutLook>> => {
  const look = await lookForPreset(editor);
  try {
    return await useLayoutPresetsStore.getState().add(name, look);
  } catch (error) {
    await forgetImage(look);
    throw error;
  }
};

/** Puts the editor's current look into an existing preset ("Update from current"). */
export const updateLayoutPreset = async (
  editor: VideoEditorStore,
  presetId: string
): Promise<void> => {
  const look = await lookForPreset(editor);
  let previous: Preset<LayoutLook> | null;
  try {
    previous = await useLayoutPresetsStore
      .getState()
      .replaceValue(presetId, look);
  } catch (error) {
    await forgetImage(look);
    throw error;
  }
  if (!previous) {
    await forgetImage(look);
    return;
  }
  if (imageOf(previous.value) !== imageOf(look)) {
    await forgetImage(previous.value);
  }
};

export const deleteLayoutPreset = async (presetId: string): Promise<void> => {
  const removed = await useLayoutPresetsStore.getState().remove(presetId);
  if (removed) {
    await forgetImage(removed.value);
  }
};

export interface ApplyLayoutResult {
  /**
   * The preset's background image was gone: the rest of the look was
   * applied and the video kept its own background.
   */
  imageMissing: boolean;
}

/** Gives the video the preset's look, as one undo step. */
export const applyLayoutPreset = async (
  editor: VideoEditorStore,
  preset: Preset<LayoutLook>
): Promise<ApplyLayoutResult> => {
  let look = preset.value;
  let imageMissing = false;
  const { background } = look.frame;
  if (background.type === "image") {
    const name = await importPresetImage(
      editor.getState().projectDir,
      background.path
    );
    if (name) {
      look = withBackground(look, { ...background, path: name });
    } else {
      imageMissing = true;
      look = withBackground(look, editor.getState().edit.frame.background);
    }
  }
  editor
    .getState()
    .applyEdit((edit) => applyLayoutLook(edit, look), APPLY_LAYOUT_LABEL);
  return { imageMissing };
};

export const saveCaptionStylePreset = (
  editor: VideoEditorStore,
  name: string
): Promise<Preset<CaptionStyle>> =>
  useCaptionStylePresetsStore
    .getState()
    .add(name, captureCaptionStyle(editor.getState().edit));

export const updateCaptionStylePreset = async (
  editor: VideoEditorStore,
  presetId: string
): Promise<void> => {
  await useCaptionStylePresetsStore
    .getState()
    .replaceValue(presetId, captureCaptionStyle(editor.getState().edit));
};

export const deleteCaptionStylePreset = async (
  presetId: string
): Promise<void> => {
  await useCaptionStylePresetsStore.getState().remove(presetId);
};

/** Gives the captions the preset's style, as one undo step. */
export const applyCaptionStylePreset = (
  editor: VideoEditorStore,
  preset: Preset<CaptionStyle>
): void => {
  editor
    .getState()
    .applyEdit(
      (edit) => applyCaptionStyle(edit, preset.value),
      APPLY_CAPTION_STYLE_LABEL
    );
};
