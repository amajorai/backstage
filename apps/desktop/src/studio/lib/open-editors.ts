// The video editor stores of the recordings that are open in a tab, by
// project id. A rename from the gallery goes through the open editor, so the
// editor's next autosave does not write the old name back.

import type { VideoEditorStore } from "@/studio/stores/video-editor-store";

const openEditors = new Map<string, VideoEditorStore>();

/** Registers an editor while it is mounted. Returns the unregister. */
export const registerOpenEditor = (
  projectId: string,
  store: VideoEditorStore
): (() => void) => {
  openEditors.set(projectId, store);
  return () => {
    if (openEditors.get(projectId) === store) {
      openEditors.delete(projectId);
    }
  };
};

export const openEditorFor = (
  projectId: string
): VideoEditorStore | undefined => openEditors.get(projectId);

/** Every open video editor (an update install saves each one first). */
export const allOpenEditors = (): VideoEditorStore[] => [
  ...openEditors.values(),
];
