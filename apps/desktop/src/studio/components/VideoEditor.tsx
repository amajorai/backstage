import { Button } from "@repo/ui/button";
import { toast } from "@yusufceng1z/ding-react";
import { FileX, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/shared/loading-skeleton";
import { logger } from "@/lib/logger";
import { sampleList } from "@/lib/skeleton-samples";
import { cn } from "@/lib/utils";
import { STUDIO_ACCENT } from "@/studio/components/studio-theme";
import { useEditorShortcuts } from "@/studio/components/use-editor-shortcuts";
import { VideoEditorWorkspace } from "@/studio/components/VideoEditorWorkspace";
import { adoptBackgroundImage } from "@/studio/lib/background-image";
import { missingTracksMessage } from "@/studio/lib/missing-tracks";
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
  | {
      status: "ready";
      store: VideoEditorStore;
      /** Names the files that are gone, or null when all are there. */
      missingTracks: string | null;
    }
  | {
      status: "failed";
      kind: "newer-version" | "missing" | "other";
      title: string;
      message: string;
    };

/** Long enough to read two sentences. */
const WARNING_MS = 10_000;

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
  const project = await adoptBackgroundImage(
    projectDir,
    await loadProject(projectDir)
  );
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
    missingTracks: missingTracksMessage(project.sources, media),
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

  // Once for each opened project, when it is first on screen: a message of
  // another tab would replace it.
  const missingTracks = state.status === "ready" ? state.missingTracks : null;
  const warnedStoreRef = useRef<VideoEditorStore | null>(null);
  useEffect(() => {
    if (!(onScreen && store && missingTracks)) {
      return;
    }
    if (warnedStoreRef.current === store) {
      return;
    }
    warnedStoreRef.current = store;
    toast.warning("Part of the recording is missing", {
      description: missingTracks,
      duration: WARNING_MS,
    });
  }, [onScreen, store, missingTracks]);

  if (state.status === "loading") {
    return <VideoEditorSkeleton />;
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

/**
 * The editor's islands (header, preview, timeline, inspector) as a skeleton
 * while a project opens. Skullet's own wrappers get the full height too, so
 * the layout fills the tab as the workspace does.
 */
export const VideoEditorSkeleton = () => (
  <Skeleton
    className="h-full w-full [&>[skullet-pane]>[skullet-loading]>[skullet-ghost]]:h-full [&>[skullet-pane]>[skullet-loading]]:h-full [&>[skullet-pane]]:h-full"
    label="Opening recording"
    loading
  >
    <div
      className={cn(
        "flex h-full w-full flex-col gap-2 overflow-hidden px-3 pb-3",
        STUDIO_ACCENT
      )}
    >
      <div className="mt-1 flex h-10 shrink-0 items-center justify-between gap-2">
        <span className="font-medium text-sm">Sample recording name</span>
        <div className="h-8 w-24 rounded-full" skullet-block="" />
      </div>
      <div className="flex min-h-0 flex-1 gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="bs-island bs-island-panel min-h-0 flex-1 overflow-hidden p-6">
            <div className="h-full w-full rounded-sm" skullet-block="" />
          </div>
          <div className="bs-island bs-island-panel shrink-0 overflow-hidden p-3">
            <div className="h-40 w-full rounded-md" skullet-block="" />
          </div>
        </div>
        <div className="bs-island bs-island-panel flex w-80 shrink-0 flex-col gap-4 p-4">
          {sampleList(4, (i) => (
            <div className="flex flex-col gap-1" key={i}>
              <span className="font-medium text-sm">Setting name</span>
              <span className="text-muted-foreground text-xs">
                A line that says what this setting does
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  </Skeleton>
);
