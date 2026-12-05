import { Button } from "@repo/ui/button";
import { Spinner } from "@repo/ui/spinner";
import { FileX, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { logger } from "@/lib/logger";
import { useEditorShortcuts } from "@/studio/components/use-editor-shortcuts";
import { VideoEditorWorkspace } from "@/studio/components/VideoEditorWorkspace";
import {
  loadCursorTrack,
  loadProject,
  mediaExists,
  mediaUrl,
  ProjectFileMissingError,
} from "@/studio/lib/project-storage";
import {
  createVideoEditorStore,
  type EditorMediaUrls,
  VideoEditorProvider,
  type VideoEditorStore,
} from "@/studio/stores/video-editor-store";
import {
  type CursorTrackFile,
  hasRecording,
  type RecordingProject,
  type StudioProject,
  UnsupportedSchemaError,
} from "@/studio/types";

export interface VideoEditorProps {
  /** Absolute path of the project folder (`<appData>/recordings/<id>`). */
  projectDir: string;
  /** False while another tab has the focus: shortcuts are unbound. */
  isActive: boolean;
  /**
   * False while the tab is out of sight: playback stops. In a split view a
   * recording can be on screen, and keep playing, without the focus.
   * Defaults to `isActive`.
   */
  isVisible?: boolean;
  onClose: () => void;
  onExport: (project: RecordingProject) => void;
  /** Called with the editor store once the project is open, and null after. */
  onStoreChange?: (store: VideoEditorStore | null) => void;
}

type LoadState =
  | { status: "loading" }
  | { status: "ready"; store: VideoEditorStore }
  | {
      status: "failed";
      kind: "newer-version" | "missing" | "other";
      title: string;
      message: string;
    };

const urlIfPresent = async (
  projectDir: string,
  fileName: string | undefined
): Promise<string | null> => {
  if (!fileName) {
    return null;
  }
  if (!(await mediaExists(projectDir, fileName))) {
    return null;
  }
  return await mediaUrl(projectDir, fileName);
};

const loadCursorSafely = async (
  projectDir: string,
  project: StudioProject
): Promise<CursorTrackFile | null> => {
  try {
    return await loadCursorTrack(projectDir, project);
  } catch (error) {
    // Without cursor data the video still edits; only the drawn cursor is lost.
    logger.warn(
      { err: error, projectDir },
      "[VideoEditor] Cursor track unreadable"
    );
    return null;
  }
};

const openProject = async (projectDir: string): Promise<LoadState> => {
  const project = await loadProject(projectDir);
  if (!hasRecording(project)) {
    // A blank project (schema 3 "New video") has no recording, and this
    // editor, its preview and the export all run on the recording.
    return {
      status: "failed",
      kind: "newer-version",
      title: "This video has no recording",
      message:
        "It was made as a new video from imported media, which this version of Backstage cannot edit yet. Update Backstage to open it. It was not changed.",
    };
  }
  const { display } = project.sources;
  if (!(await mediaExists(projectDir, display.path))) {
    return {
      status: "failed",
      kind: "missing",
      title: "The screen recording is missing",
      message: `The file ${display.path} is no longer in the project folder, so there is nothing to edit.`,
    };
  }
  const [cursorTrack, displayUrl, camera, microphone, systemAudio] =
    await Promise.all([
      loadCursorSafely(projectDir, project),
      mediaUrl(projectDir, display.path),
      urlIfPresent(projectDir, project.sources.camera?.path),
      urlIfPresent(projectDir, project.sources.microphone?.path),
      urlIfPresent(projectDir, project.sources.systemAudio?.path),
    ]);
  const media: EditorMediaUrls = {
    display: displayUrl,
    camera,
    microphone,
    systemAudio,
  };
  return {
    status: "ready",
    store: createVideoEditorStore({ projectDir, project, cursorTrack, media }),
  };
};

const failureFor = (error: unknown): LoadState => {
  if (error instanceof UnsupportedSchemaError) {
    return {
      status: "failed",
      kind: "newer-version",
      title: "Made with a newer Backstage",
      message:
        "This recording was saved by a newer version of Backstage. Update Backstage to open it. It was not changed.",
    };
  }
  if (error instanceof ProjectFileMissingError) {
    return {
      status: "failed",
      kind: "missing",
      title: "Recording not found",
      message:
        "The project file of this recording is missing. It may have been moved or deleted.",
    };
  }
  return {
    status: "failed",
    kind: "other",
    title: "The recording could not be opened",
    message: error instanceof Error ? error.message : String(error),
  };
};

/**
 * The video editor for one recording project. Loads the project, then hands
 * a store of its own (never shared with another tab) to the workspace.
 */
export const VideoEditor = ({
  projectDir,
  isActive,
  isVisible,
  onClose,
  onExport,
  onStoreChange,
}: VideoEditorProps) => {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const store = state.status === "ready" ? state.store : null;

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    const run = async () => {
      try {
        const next = await openProject(projectDir);
        if (!cancelled) {
          setState(next);
        }
      } catch (error) {
        logger.error(
          { err: error, projectDir, attempt },
          "[VideoEditor] Failed to open project"
        );
        if (!cancelled) {
          setState(failureFor(error));
        }
      }
    };
    run().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [projectDir, attempt]);

  useEditorShortcuts(store, isActive);

  const onStoreChangeRef = useRef(onStoreChange);
  onStoreChangeRef.current = onStoreChange;
  useEffect(() => {
    if (!store) {
      return;
    }
    onStoreChangeRef.current?.(store);
    return () => {
      onStoreChangeRef.current?.(null);
    };
  }, [store]);

  // A hidden tab never keeps playing.
  const onScreen = isVisible ?? isActive;
  useEffect(() => {
    if (!onScreen && store) {
      store.getState().setPlaying(false);
    }
  }, [onScreen, store]);

  if (state.status === "loading") {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-muted-foreground text-sm">
        <Spinner className="size-6" />
        Opening recording
      </div>
    );
  }

  if (state.status === "failed") {
    const Icon = state.kind === "missing" ? FileX : TriangleAlert;
    return (
      <div
        className="flex h-full w-full flex-col items-center justify-center gap-3 p-8 text-center"
        role="alert"
      >
        <Icon aria-hidden="true" className="size-8 text-muted-foreground" />
        <h2 className="font-medium text-base">{state.title}</h2>
        <p className="max-w-md text-muted-foreground text-sm">
          {state.message}
        </p>
        <div className="mt-2 flex gap-2">
          {state.kind === "other" && (
            <Button
              onClick={() => setAttempt((value) => value + 1)}
              size="sm"
              variant="outline"
            >
              Try again
            </Button>
          )}
          <Button onClick={onClose} size="sm" variant="muted">
            Close
          </Button>
        </div>
      </div>
    );
  }

  return (
    <VideoEditorProvider store={state.store}>
      <VideoEditorWorkspace onClose={onClose} onExport={onExport} />
    </VideoEditorProvider>
  );
};
