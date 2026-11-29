// The video tabs of the app shell: one VideoEditor per open recording, next
// to the image editor. Each sits in its own workspace pane, which keeps it
// mounted while hidden, so undo history and playhead survive a tab switch,
// like image tabs.

import { useRef } from "react";
import { useRecordingsStore } from "@/stores/use-recordings-store";
import { useTabsStore, type VideoTabEntry } from "@/stores/use-tabs-store";
import { VideoEditor } from "@/studio/components/VideoEditor";
import { registerOpenEditor } from "@/studio/lib/open-editors";
import { useStudioUiStore } from "@/studio/stores/studio-ui-store";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";

interface VideoTabPaneProps {
  tab: VideoTabEntry;
  /** The tab has the focus: its shortcuts are live. */
  isActive: boolean;
  /** The tab is on screen, alone or in a split. Defaults to `isActive`. */
  isVisible?: boolean;
}

/** Keeps the library index and the tab label in step with the editor. */
const watchEditor = (
  tab: VideoTabEntry,
  store: VideoEditorStore
): (() => void) => {
  const unregister = registerOpenEditor(tab.projectId, store);
  let lastName = store.getState().project.name;
  // A tab restored from disk may carry an older name than project.json.
  if (tab.name !== lastName) {
    useTabsStore.getState().updateVideoTabName(tab.projectId, lastName);
  }
  let lastSaveState = store.getState().saveState;
  const unsubscribe = store.subscribe((state) => {
    if (state.project.name !== lastName) {
      lastName = state.project.name;
      useTabsStore.getState().updateVideoTabName(tab.projectId, lastName);
      useRecordingsStore
        .getState()
        .noteRenamed(tab.projectId, lastName)
        .catch(() => undefined);
    }
    // After each autosave the library re-reads duration and size.
    if (state.saveState !== lastSaveState) {
      lastSaveState = state.saveState;
      if (state.saveState === "saved") {
        useRecordingsStore
          .getState()
          .refreshProject(tab.projectId)
          .catch(() => undefined);
      }
    }
  });
  return () => {
    unsubscribe();
    unregister();
  };
};

/** One recording's editor. Its workspace pane hides and shows it. */
export const VideoTabPane = ({
  tab,
  isActive,
  isVisible = isActive,
}: VideoTabPaneProps) => {
  const stopWatching = useRef<(() => void) | null>(null);
  return (
    <div
      className="mx-1 mb-1 flex min-h-0 flex-1 overflow-hidden rounded-xl border-2 border-border bg-background"
      data-dialog-container={isVisible ? "active" : undefined}
    >
      <VideoEditor
        isActive={isActive}
        isVisible={isVisible}
        onClose={() => useTabsStore.getState().closeTab(tab.id)}
        onExport={(project) =>
          useStudioUiStore
            .getState()
            .openExport({ project, projectDir: tab.projectDir })
        }
        onStoreChange={(store) => {
          stopWatching.current?.();
          stopWatching.current = store ? watchEditor(tab, store) : null;
        }}
        projectDir={tab.projectDir}
      />
    </div>
  );
};
