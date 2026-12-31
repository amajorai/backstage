// Keeps a copy of unsaved work on disk and offers it after a crash.
import { useEffect, useRef, useState } from "react";
import { findUnsavedWork } from "@/lib/find-unsaved-work";
import { replacePages } from "@/lib/load-editor-project";
import {
  deleteRecovery,
  type StoredPages,
  saveRecovery,
} from "@/lib/revision-storage";
import {
  useEditorStore,
  useEditorStoreApi,
} from "@/stores/editor-store-context";
import { holdsProject } from "@/stores/editor-store-registry";
import type { ThumbnailItem } from "@/stores/use-gallery-store";

const SAVE_EVERY_MS = 60_000;

export function useCrashRecovery(projectId: string, savedHistoryIndex: number) {
  const editorStore = useEditorStoreApi();
  const historyIndex = useEditorStore((s) => s.historyIndex);
  const savedHistoryIndexRef = useRef(savedHistoryIndex);
  savedHistoryIndexRef.current = savedHistoryIndex;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Work of an earlier session that was never saved. */
  const [found, setFound] = useState<StoredPages | null>(null);

  // At most every 60s while there are unsaved changes. A throttle, not a
  // debounce: a pending timer is NOT restarted by further edits, so
  // continuous editing still gets a recovery file (B16).
  useEffect(() => {
    if (historyIndex === savedHistoryIndex || timerRef.current) {
      return;
    }
    timerRef.current = setTimeout(async () => {
      timerRef.current = null;
      const state = editorStore.getState();
      // Saved in the meantime: nothing to recover. And the empty canvas of a
      // project that could not be read never replaces its recovery file.
      if (
        holdsProject(editorStore) &&
        state.historyIndex !== savedHistoryIndexRef.current
      ) {
        await saveRecovery(projectId, state);
      }
    }, SAVE_EVERY_MS);
  }, [historyIndex, savedHistoryIndex, projectId, editorStore]);

  // Drop a pending save when the project changes or on unmount, so one
  // project's pages are never written as another's recovery
  // biome-ignore lint/correctness/useExhaustiveDependencies: the project is what the pending save belongs to.
  useEffect(
    () => () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    },
    [projectId]
  );

  return {
    /** Looks for work that is newer than the saved project. */
    check: async (thumbnail: ThumbnailItem) =>
      setFound(await findUnsavedWork(thumbnail)),
    discard: () => {
      deleteRecovery(projectId);
      setFound(null);
    },
    /** Leaves the question open for the next time the project is opened. */
    dismiss: () => setFound(null),
    isFound: found !== null,
    // One undoable step that also marks the project unsaved. The recovery file
    // is kept until the next successful save, so it is not lost a second time.
    recover: () => {
      if (found) {
        replacePages(editorStore, found, "Recover unsaved work");
      }
      setFound(null);
    },
  };
}
