// Writes an open video before its tab goes. The editor autosaves, so usually
// there is nothing left to do; a disk that is full, gone or locked is the
// case this finds out about while the edits are still in the open editor.

import type {
  VideoEditorState,
  VideoEditorStore,
} from "@/studio/stores/video-editor-store";

/** A disk that hangs must not keep a tab from closing for longer than this. */
export const SAVE_BEFORE_CLOSE_MS = 5000;

const TOO_SLOW = "Saving is taking too long.";

/** Changes came in during the save, and that save did not fail. */
const changedSince = ({ dirty, saveState, closed }: VideoEditorState) =>
  dirty && saveState !== "error" && !closed;

/** Saves what is unsaved. Returns why it could not be saved, or null. */
export const saveOpenEditor = async (
  editor: VideoEditorStore,
  limitMs = SAVE_BEFORE_CLOSE_MS
): Promise<string | null> => {
  let late = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      late = true;
      resolve();
    }, limitMs);
  });
  const saveAll = async (): Promise<void> => {
    do {
      await editor.getState().save();
    } while (changedSince(editor.getState()) && !late);
  };
  await Promise.race([saveAll(), limit]);
  clearTimeout(timer);
  const { dirty, saveError, closed } = editor.getState();
  return dirty && !closed ? (saveError ?? TOO_SLOW) : null;
};
