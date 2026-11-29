// The video tabs of the app shell: one VideoEditor per open recording, next
// to the image editor. Hidden tabs stay mounted (display: none) so their
// undo history and playhead survive a tab switch, like image tabs.

import { useRef } from "react";
import { useRecordingsStore } from "@/stores/use-recordings-store";
import { useTabsStore, type VideoTabEntry } from "@/stores/use-tabs-store";
import { VideoEditor } from "@/studio/components/VideoEditor";
import { registerOpenEditor } from "@/studio/lib/open-editors";
import { useStudioUiStore } from "@/studio/stores/studio-ui-store";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";

interface VideoTabPaneProps {
  tab: VideoTabEntry;
  isActive: boolean;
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

const VideoTabPane = ({ tab, isActive }: VideoTabPaneProps) => {
  const stopWatching = useRef<(() => void) | null>(null);
  return (
    <div
      className="mx-1 mb-1 flex flex-1 overflow-hidden rounded-xl border-2 border-border bg-background"
      data-dialog-container={isActive ? "active" : undefined}
      style={{ display: isActive ? "flex" : "none" }}
    >
      <VideoEditor
        isActive={isActive}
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

export const VideoTabs = () => {
  const tabs = useTabsStore((state) => state.tabs);
  const activeTabId = useTabsStore((state) => state.activeTabId);
  return (
    <>
      {tabs.map((tab) =>
        tab.kind === "video" ? (
          <VideoTabPane
            isActive={tab.id === activeTabId}
            key={tab.id}
            tab={tab}
          />
        ) : null
      )}
    </>
  );
};
