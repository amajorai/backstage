import { ResizablePanel } from "@/components/ui/resizable-panel";
import { cn } from "@/lib/utils";
import { Inspector } from "@/studio/components/Inspector";
import { PreviewCanvas } from "@/studio/components/PreviewCanvas";
import { STUDIO_ACCENT } from "@/studio/components/studio-theme";
import { Timeline } from "@/studio/components/Timeline";
import { VideoEditorHeader } from "@/studio/components/VideoEditorHeader";
import type { StudioProject } from "@/studio/types";

interface VideoEditorWorkspaceProps {
  onClose: () => void;
  onExport: (project: StudioProject) => void;
}

/**
 * Editor layout inside a `VideoEditorProvider`: header, preview in the
 * middle, inspector on the right, timeline at the bottom. The timeline is as
 * tall as its rows and the preview takes every pixel that is left.
 */
export const VideoEditorWorkspace = ({
  onClose,
  onExport,
}: VideoEditorWorkspaceProps) => (
  <div
    className={cn(
      "flex h-full w-full flex-col overflow-hidden bg-background",
      STUDIO_ACCENT
    )}
  >
    <VideoEditorHeader onClose={onClose} onExport={onExport} />
    <div className="flex min-h-0 flex-1">
      <div className="relative flex min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 bg-muted/50">
          <PreviewCanvas />
        </div>
        <div className="shrink-0 border-border border-t">
          <Timeline />
        </div>
      </div>
      <ResizablePanel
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
