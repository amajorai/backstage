// The video editor stores of the recordings that are open in a tab, by
// project id. A rename from the gallery goes through the open editor, so the
// editor's next autosave does not write the old name back.

import type { VideoEditorStore } from "@/studio/stores/video-editor-store";

const openEditors = new Map<string, VideoEditorStore>();
/** Called once, when the editor of that project opens. */
const waiting = new Map<string, Set<(store: VideoEditorStore) => void>>();

/** Registers an editor while it is mounted. Returns the unregister. */
export const registerOpenEditor = (
  projectId: string,
  store: VideoEditorStore
): (() => void) => {
  openEditors.set(projectId, store);
  const waiters = waiting.get(projectId) ?? [];
  waiting.delete(projectId);
  for (const tell of waiters) {
    tell(store);
  }
  return () => {
    if (openEditors.get(projectId) === store) {
      openEditors.delete(projectId);
    }
  };
};

export const openEditorFor = (
  projectId: string
): VideoEditorStore | undefined => openEditors.get(projectId);

/** The editor of a tab that is still opening; null when it does not in time. */
export const whenEditorOpens = (
  projectId: string,
  limitMs: number
): Promise<VideoEditorStore | null> => {
  const open = openEditors.get(projectId);
  if (open) {
    return Promise.resolve(open);
  }
  return new Promise((resolve) => {
    const waiters = waiting.get(projectId) ?? new Set();
    waiting.set(projectId, waiters);
    const tell = (store: VideoEditorStore) => {
      clearTimeout(timer);
      resolve(store);
    };
    const timer = setTimeout(() => {
      waiters.delete(tell);
      resolve(null);
    }, limitMs);
    waiters.add(tell);
  });
};

/** Every open video editor (an update install saves each one first). */
export const allOpenEditors = (): VideoEditorStore[] => [
  ...openEditors.values(),
];
