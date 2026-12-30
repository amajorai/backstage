// Saving of one video editor store: a debounced autosave after every change,
// one save at a time (a change during a save queues one more), and the save
// state the header shows. Only the edit and the project metadata are
// written; nothing ephemeral (playhead, selection, a collaboration session's
// presence) is part of what is saved.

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
  /** Saves pending changes and stops the timer. Safe to call twice. */
  dispose: () => Promise<void>;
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
  const saveNow = async (): Promise<void> => {
    clear();
    if (inFlight) {
      saveQueued = true;
    } else {
      inFlight = saveAll();
    }
    await inFlight;
  };

  return {
    markDirty: () => {
      set({ dirty: true, saveState: "pending" });
      clear();
      timer = setTimeout(() => {
        timer = null;
        saveNow().catch(() => undefined);
      }, delayMs);
    },
    saveNow,
    dispose: async () => {
      const hadTimer = timer !== null;
      clear();
      if (hadTimer || get().dirty) {
        await saveNow();
      } else if (inFlight) {
        await inFlight;
      }
    },
  };
};
