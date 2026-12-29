import { Button } from "@repo/ui/button";
import { ArrowLeft, Download, Redo2, Undo2, Users } from "lucide-react";
import { useRef, useState } from "react";
import { isCollabFeatureEnabled } from "@/collab/feature";
import { ProjectModeSwitch } from "@/components/editor/project-mode-switch";
import { TitleBar } from "@/components/TitleBar";
import * as sounds from "@/lib/sounds";
import { CollabPeers } from "@/studio/components/CollabPeers";
import { CollabSessionButton } from "@/studio/components/collab-session-button";
import { SaveIndicator } from "@/studio/components/SaveIndicator";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";
import { runModeSwitch } from "@/studio/studio-actions";
import type { RecordingProject } from "@/studio/types";

interface VideoEditorHeaderProps {
  onClose: () => void;
  onExport: (project: RecordingProject) => void;
  /** Opens the session demo (dev builds with the collaboration switch on). */
  onOpenDemo?: () => void;
}

export const VideoEditorHeader = ({
  onClose,
  onExport,
  onOpenDemo,
}: VideoEditorHeaderProps) => {
  const store = useVideoEditorStore();
  const name = useVideoEditor((state) => state.project.name);
  const canUndo = useVideoEditor((state) => state.canUndo);
  const canRedo = useVideoEditor((state) => state.canRedo);
  const undoLabel = useVideoEditor((state) => state.undoLabel);
  const redoLabel = useVideoEditor((state) => state.redoLabel);
  const [draftName, setDraftName] = useState<string | null>(null);
  const cancelNameRef = useRef(false);

  const commitName = () => {
    if (draftName !== null && !cancelNameRef.current) {
      store.getState().rename(draftName);
    }
    cancelNameRef.current = false;
    setDraftName(null);
  };

  return (
    <TitleBar
      actions={
        <div className="flex items-center gap-1">
          <ProjectModeSwitch
            mode="timeline"
            onSwitch={() =>
              runModeSwitch(
                "image",
                async () => {
                  const state = store.getState();
                  state.setPlaying(false);
                  // The link to a new design is written with the project.
                  await state.save();
                  const { openTimelineAsDesign } = await import(
                    "@/studio/lib/design-timeline"
                  );
                  await openTimelineAsDesign({
                    projectDir: state.projectDir,
                    project: { ...state.project, edit: state.edit },
                    playheadMs: state.playheadMs,
                    setDesignId: (designId) => {
                      store.getState().setDesignId(designId);
                      store
                        .getState()
                        .save()
                        .catch(() => undefined);
                    },
                  });
                },
                true
              )
            }
          />
          <span aria-hidden className="mx-1 h-4 w-px bg-border" />
          <CollabPeers />
          {isCollabFeatureEnabled() && <CollabSessionButton />}
          {onOpenDemo && (
            <Button
              className="mr-1"
              onClick={() => {
                sounds.click();
                onOpenDemo();
              }}
              size="sm"
              title="Two editors of this recording on one in-memory network"
              variant="ghost"
            >
              <Users />
              Session demo
            </Button>
          )}
          <Button
            aria-label={undoLabel ? `Undo ${undoLabel}` : "Undo"}
            disabled={!canUndo}
            onClick={() => {
              sounds.click();
              store.getState().undo();
            }}
            size="icon-sm"
            title={undoLabel ? `Undo ${undoLabel} (Ctrl+Z)` : "Undo (Ctrl+Z)"}
            variant="ghost"
          >
            <Undo2 />
          </Button>
          <Button
            aria-label={redoLabel ? `Redo ${redoLabel}` : "Redo"}
            disabled={!canRedo}
            onClick={() => {
              sounds.click();
              store.getState().redo();
            }}
            size="icon-sm"
            title={
              redoLabel
                ? `Redo ${redoLabel} (Ctrl+Shift+Z)`
                : "Redo (Ctrl+Shift+Z)"
            }
            variant="ghost"
          >
            <Redo2 />
          </Button>
          <Button
            className="ml-2"
            onClick={() => {
              sounds.click();
              const state = store.getState();
              state.setPlaying(false);
              onExport({ ...state.project, edit: state.edit });
            }}
            size="sm"
          >
            <Download />
            Export
          </Button>
        </div>
      }
      showIcon={false}
      title={
        <div className="flex min-w-0 items-center gap-2">
          <Button
            aria-label="Close video editor"
            onClick={() => {
              sounds.click();
              onClose();
            }}
            size="icon-sm"
            title="Close"
            variant="ghost"
          >
            <ArrowLeft />
          </Button>
          <input
            aria-label="Project name"
            className="w-48 min-w-0 truncate rounded-md border border-transparent bg-transparent px-1.5 py-1 font-medium text-sm outline-none hover:border-border focus:border-ring"
            onBlur={commitName}
            onChange={(event) => setDraftName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.currentTarget.blur();
              } else if (event.key === "Escape") {
                cancelNameRef.current = true;
                event.currentTarget.blur();
              }
            }}
            value={draftName ?? name}
          />
          <SaveIndicator />
        </div>
      }
    />
  );
};
