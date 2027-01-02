// Gives the open video a style: one undo step, and the numbers of the result
// against the style's. The editor's Style section and the agent tools both
// call this.

import {
  type AiContext,
  isVideoLocked,
  speechTranscript,
} from "@/studio/ai/actions";
import { liveAiContext } from "@/studio/ai/engines/live";
import {
  applyEditStyle,
  type StyleContext,
  withParts,
} from "@/studio/presets/edit-style/apply";
import { checkEdit } from "@/studio/presets/edit-style/check";
import type {
  EditStyle,
  StyleCheck,
  StylePartKey,
} from "@/studio/presets/edit-style/types";
import { readPauses, readVoice } from "@/studio/presets/edit-style/video-sound";
import { withBackground } from "@/studio/presets/layout-look";
import { importPresetImage } from "@/studio/presets/preset-images";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";

export const APPLY_STYLE_LABEL = "Apply style";

/** What the style needs to know of the video; listens only for pace and sound. */
export const readStyleContext = async (
  editor: VideoEditorStore,
  style: EditStyle,
  ai: AiContext = liveAiContext
): Promise<StyleContext> => {
  const silences = style.pace?.on ? await readPauses(editor, ai) : [];
  return {
    project: editor.getState().project,
    silences,
    words: speechTranscript(editor)?.words ?? [],
    ...(style.sound?.on ? { voice: await readVoice(editor, ai) } : {}),
    createId: () => crypto.randomUUID(),
  };
};

/** The style with its background picture copied into the project. */
const withPicture = async (
  editor: VideoEditorStore,
  style: EditStyle
): Promise<EditStyle> => {
  const { layout } = style;
  if (!(layout?.on && layout.value.frame.background.type === "image")) {
    return style;
  }
  const { background } = layout.value.frame;
  const { edit, projectDir } = editor.getState();
  const name = await importPresetImage(projectDir, background.path);
  return {
    ...style,
    layout: {
      ...layout,
      value: {
        ...layout.value,
        ...withBackground(
          layout.value,
          name ? { ...background, path: name } : edit.frame.background
        ),
      },
    },
  };
};

/**
 * Applies the style as one undo step and returns how the video compares.
 * `parts` picks what to apply; without it, the parts the style has on.
 */
export const applyEditStyleToEditor = async (
  editor: VideoEditorStore,
  style: EditStyle,
  parts?: readonly StylePartKey[],
  ai: AiContext = liveAiContext
): Promise<StyleCheck[]> => {
  const wanted = await withPicture(
    editor,
    parts ? withParts(style, parts) : style
  );
  if (wanted.pace?.on && isVideoLocked(editor)) {
    throw new Error(
      "The video track is locked. Unlock it, or switch off the pace of this style."
    );
  }
  const context = await readStyleContext(editor, wanted, ai);
  editor
    .getState()
    .applyEdit(
      (edit) => applyEditStyle(edit, wanted, context),
      APPLY_STYLE_LABEL
    );
  return checkEdit(editor.getState().edit, wanted, context);
};

/** How the open video compares with the style now. */
export const checkEditorStyle = async (
  editor: VideoEditorStore,
  style: EditStyle,
  ai: AiContext = liveAiContext
): Promise<StyleCheck[]> =>
  checkEdit(
    editor.getState().edit,
    style,
    await readStyleContext(editor, style, ai)
  );
