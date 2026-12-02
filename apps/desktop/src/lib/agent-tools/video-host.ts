// The real `VideoToolHost`: the video tab in front and the app's local AI
// engines.

import { useTabsStore } from "@/stores/use-tabs-store";
import { liveAiContext } from "@/studio/ai/engines/live";
import { openEditorFor } from "@/studio/lib/open-editors";
import type { ActiveVideo, VideoToolHost } from "./video";

const activeVideo = (): ActiveVideo | null => {
  const { activeTabId, tabs } = useTabsStore.getState();
  const tab = tabs.find((candidate) => candidate.id === activeTabId);
  if (!tab || tab.kind !== "video") {
    return null;
  }
  const editor = openEditorFor(tab.projectId);
  return editor ? { projectId: tab.projectId, editor } : null;
};

export const appVideoHost: VideoToolHost = {
  activeVideo,
  context: liveAiContext,
};
