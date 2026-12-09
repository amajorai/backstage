// Dev builds only: the two-editor session demo (see `demo-session.ts`). It
// takes the place of the editor it was opened from until it is closed.

import { Button } from "@repo/ui/button";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  type CollabDemoSession,
  DEMO_LATENCY_MS,
  startCollabDemo,
} from "@/collab/demo/demo-session";
import { click as playClick } from "@/lib/sounds";
import { VideoEditorSkeleton } from "@/studio/components/VideoEditor";
import { VideoEditorWorkspace } from "@/studio/components/VideoEditorWorkspace";
import {
  VideoEditorProvider,
  type VideoEditorState,
} from "@/studio/stores/video-editor-store";
import type { RecordingProject } from "@/studio/types";

export interface CollabDemoProps {
  /** The editor the demo starts from; read once. */
  source: VideoEditorState;
  onClose: () => void;
  onExport: (project: RecordingProject) => void;
}

export const CollabDemo = ({ source, onClose, onExport }: CollabDemoProps) => {
  const [session, setSession] = useState<CollabDemoSession | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // `source` is a snapshot of the editor when the demo opened.
  // biome-ignore lint/correctness/useExhaustiveDependencies: started once.
  useEffect(() => {
    const started = startCollabDemo(source);
    setSession(started);
    return () => started.stop();
  }, []);

  // Keys pressed in the demo stay in it: the editor underneath listens on
  // the window and would take Ctrl+Z or Space as its own.
  useEffect(() => {
    const root = rootRef.current;
    const keepInside = (event: KeyboardEvent) => event.stopPropagation();
    root?.addEventListener("keydown", keepInside);
    return () => root?.removeEventListener("keydown", keepInside);
  }, []);

  return (
    <div
      className="flex h-full w-full flex-col overflow-hidden bg-background"
      ref={rootRef}
    >
      <div className="flex h-10 shrink-0 items-center gap-3 border-border border-b px-3">
        <span className="font-medium text-sm">Session demo</span>
        <span className="truncate text-muted-foreground text-xs">
          Two editors of this recording on one in-memory network,{" "}
          {DEMO_LATENCY_MS} ms apart. Nothing here is saved.
        </span>
        <Button
          className="ml-auto"
          onClick={() => {
            playClick();
            onClose();
          }}
          size="sm"
          variant="ghost"
        >
          <X />
          Close demo
        </Button>
      </div>
      {session ? (
        <div className="grid min-h-0 flex-1 grid-cols-2 divide-x divide-border">
          {session.panes.map((pane) => (
            <section
              aria-label={`Editor of ${pane.user.name}`}
              className="min-h-0 min-w-0"
              key={pane.user.name}
            >
              <VideoEditorProvider store={pane.store}>
                <VideoEditorWorkspace
                  onClose={onClose}
                  onExport={(project) => {
                    onClose();
                    onExport(project);
                  }}
                />
              </VideoEditorProvider>
            </section>
          ))}
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-2 divide-x divide-border">
          <div className="min-h-0 min-w-0">
            <VideoEditorSkeleton />
          </div>
          <div className="min-h-0 min-w-0">
            <VideoEditorSkeleton />
          </div>
        </div>
      )}
    </div>
  );
};
