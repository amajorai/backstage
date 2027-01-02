// The style a new recording or import gets by itself, when the user chose
// one. Applied once, as one undo step in the editor that just opened.

import { toast } from "@yusufceng1z/ding-react";
import { messageOf } from "@/lib/error-message";
import { logger } from "@/lib/logger";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { whenEditorOpens } from "@/studio/lib/open-editors";
import { applyEditStyleToEditor } from "@/studio/presets/edit-style/edit-style-actions";
import { useEditStylesStore } from "@/studio/presets/edit-style/edit-style-store";

/** A long recording on a slow disk opens well within this. */
const OPENING_LIMIT_MS = 60_000;

/** Never throws: the video is there either way, only without the style. */
export const applyDefaultStyle = async (projectId: string): Promise<void> => {
  const styleId = useAppSettingsStore.getState().defaultEditStyleId;
  if (!styleId) {
    return;
  }
  let name = "Your style";
  try {
    await useEditStylesStore.getState().load();
    const style = useEditStylesStore
      .getState()
      .presets.find(({ id }) => id === styleId);
    if (!style) {
      return;
    }
    name = `"${style.name}"`;
    const editor = await whenEditorOpens(projectId, OPENING_LIMIT_MS);
    if (!editor) {
      throw new Error("The video took too long to open.");
    }
    const before = editor.getState().edit;
    await applyEditStyleToEditor(editor, style.value);
    const { edit, closed } = editor.getState();
    if (closed) {
      throw new Error("The video was closed before the style was ready.");
    }
    if (edit !== before) {
      toast.success(`${name} was applied`, {
        description: "Undo takes it off again.",
      });
    }
  } catch (error) {
    logger.warn(
      { err: error, projectId, styleId },
      "[Styles] The default style was not applied"
    );
    toast.error(`${name} was not applied to the new video`, {
      description: messageOf(error),
    });
  }
};
