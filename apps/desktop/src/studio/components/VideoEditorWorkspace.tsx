import { Suspense, useState } from "react";
import { ResizablePanel } from "@/components/ui/resizable-panel";
import { cn } from "@/lib/utils";
import {
  CollabDemoView,
  isCollabDemoAvailable,
} from "@/studio/components/collab-demo-entry";
import { Inspector } from "@/studio/components/Inspector";
import { PreviewCanvas } from "@/studio/components/PreviewCanvas";
import { STUDIO_ACCENT } from "@/studio/components/studio-theme";
import { Timeline } from "@/studio/components/Timeline";
import { VideoEditorHeader } from "@/studio/components/VideoEditorHeader";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";
import type { RecordingProject } from "@/studio/types";

interface VideoEditorWorkspaceProps {
  onClose: () => void;
  onExport: (project: RecordingProject) => void;
}

/**
 * Editor layout inside a `VideoEditorProvider`: header, preview in the
 * middle, inspector on the right, timeline at the bottom. The timeline is as
 * tall as its rows and the preview takes every pixel that is left.
 *
 * In a dev build with the collaboration switch on, the header can open the
 * session demo, which then takes the place of this layout until it closes.
 */
export const VideoEditorWorkspace = ({
  onClose,
  onExport,
}: VideoEditorWorkspaceProps) => {
  const store = useVideoEditorStore();
  const inSession = useVideoEditor((state) => state.collab !== null);
  const [demoOpen, setDemoOpen] = useState(false);
  const openDemo =
    !inSession && isCollabDemoAvailable()
      ? () => {
          store.getState().setPlaying(false);
          setDemoOpen(true);
        }
      : undefined;

  if (demoOpen && CollabDemoView) {
    return (
      <div className={cn("h-full w-full", STUDIO_ACCENT)}>
        <Suspense fallback={null}>
          <CollabDemoView
            onClose={() => setDemoOpen(false)}
            onExport={onExport}
            source={store.getState()}
          />
        </Suspense>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex h-full w-full flex-col gap-2 overflow-hidden px-3 pb-3",
        STUDIO_ACCENT
      )}
    >
      <VideoEditorHeader
        onClose={onClose}
        onExport={onExport}
        onOpenDemo={openDemo}
      />
      {/* Preview, timeline and settings float on the floor as islands. */}
      <div className="flex min-h-0 flex-1 gap-2">
        <div className="relative flex min-w-0 flex-1 flex-col gap-2">
          <div className="bs-island bs-island-panel min-h-0 flex-1 overflow-hidden">
            <PreviewCanvas />
          </div>
          <div className="bs-island bs-island-panel shrink-0 overflow-hidden">
            <Timeline />
          </div>
        </div>
        <ResizablePanel
          className="bs-island bs-island-panel"
          defaultWidth={320}
          maxWidth={480}
          minWidth={260}
          side="right"
        >
          <Inspector />
        </ResizablePanel>
      </div>
    </div>
  );
};
