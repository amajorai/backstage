// Saving of one video editor store: a debounced autosave after every change,
// one save at a time (a change during a save queues one more), and the save
// state the header shows. Only the edit and the project metadata are
// written; nothing ephemeral (playhead, selection, a collaboration session's
// presence) is part of what is saved.
//
// Closing an editor (`dispose`) writes what is still unsaved and is the last
// save: whatever still holds the store (a job, a session) can change it, but
// no longer writes over the project, which may be open in a new editor.

import { logger } from "@/lib/logger";
import type {
  VideoEditorState,
  VideoEditorStore,
} from "@/studio/stores/video-editor-store";
import type { RecordingProject, StudioProject } from "@/studio/types";

export interface EditorAutosaveOptions {
  projectDir: string;
  saveFn: (
    projectDir: string,
    project: RecordingProject
  ) => Promise<StudioProject>;
  delayMs: number;
  get: () => VideoEditorState;
  set: VideoEditorStore["setState"];
}

export interface EditorAutosave {
  /** Marks the project dirty and saves after the delay. */
  markDirty: () => void;
  /** Saves now (cancels a pending autosave). Resolves once it is written. */
  saveNow: () => Promise<void>;
  /** Lets an editor that was closed save again (it is on screen again). */
  open: () => void;
  /**
   * Saves pending changes, then never saves again until `open`. Safe to call
   * twice. With `save: false` the pending changes are given up.
   */
  dispose: (options?: { save?: boolean }) => Promise<void>;
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const createEditorAutosave = (
  options: EditorAutosaveOptions
): EditorAutosave => {
  const { projectDir, saveFn, delayMs, get, set } = options;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> | null = null;
  let saveQueued = false;

  const clear = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const performSave = async (): Promise<void> => {
    const { project, edit } = get();
    set({ saveState: "saving", saveError: null });
    try {
      const written = await saveFn(projectDir, { ...project, edit });
      const now = get();
      // A rename or a new transcript replaces the project object.
      const changedMeanwhile = now.edit !== edit || now.project !== project;
      set({
        project: {
          ...now.project,
          schemaVersion: written.schemaVersion,
          updatedAt: written.updatedAt,
        },
        dirty: changedMeanwhile,
        saveState: changedMeanwhile ? "pending" : "saved",
      });
    } catch (error) {
      logger.error(
        { err: error, projectDir },
        "[VideoEditor] Failed to save project"
      );
      set({ saveState: "error", saveError: errorMessage(error) });
    }
  };

  /** One save, and one more for as long as changes came in meanwhile. */
  const saveAll = async (): Promise<void> => {
    try {
      do {
        saveQueued = false;
        await performSave();
      } while (saveQueued);
    } finally {
      inFlight = null;
    }
  };

  // Everyone who asks waits for the last write, not for the running one:
  // that one holds the edit from before the call.
  const write = async (): Promise<void> => {
    clear();
    if (inFlight) {
      saveQueued = true;
    } else {
      inFlight = saveAll();
    }
    await inFlight;
  };

  const markDirty = (): void => {
    set({ dirty: true, saveState: "pending" });
    clear();
    if (get().closed) {
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      write().catch(() => undefined);
    }, delayMs);
  };

  return {
    markDirty,
    saveNow: async () => {
      if (get().closed) {
        await inFlight;
      } else {
        await write();
      }
    },
    open: () => {
      if (!get().closed) {
        return;
      }
      set({ closed: false });
      if (get().dirty) {
        markDirty();
      }
    },
    dispose: async ({ save = true } = {}) => {
      const unsaved = !get().closed && (timer !== null || get().dirty);
      clear();
      set({ closed: true });
      if (!save) {
        saveQueued = false;
      } else if (unsaved) {
        await write();
        return;
      }
      await inFlight;
    },
  };
};

/**
 * Opens the store while its editor is mounted. Returns the close, which saves
 * any pending change (the autosave timer would otherwise be lost). Strict
 * mode closes a new editor and mounts it again with the same store, so a
 * mount always opens it.
 */
export const mountVideoEditor = (store: VideoEditorStore): (() => void) => {
  store.getState().open();
  return () => {
    store
      .getState()
      .dispose()
      .catch(() => undefined);
  };
};
