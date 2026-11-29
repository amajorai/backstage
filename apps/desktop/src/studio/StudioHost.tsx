// Renders the studio's app-level pieces ONCE near the root of the main
// window: the record dialog, the recording bar, the video export dialog and
// the recorder shortcuts. Every entry point (Record button, menus, command
// palette, shortcut) only flips state in `studio-ui-store`.

import { lazy, Suspense, useEffect } from "react";
import { useRecordingsStore } from "@/stores/use-recordings-store";
import { RecorderDialog } from "@/studio/recorder/RecorderDialog";
import { RecordingBar } from "@/studio/recorder/RecordingBar";
import {
  logRecorderFailure,
  stopRecordingWithFeedback,
} from "@/studio/recorder/recorder-actions";
import {
  isMacPlatform,
  recorderHotkeyAction,
} from "@/studio/recorder/recorder-hotkeys";
import { recorderStore } from "@/studio/stores/recorder-store";
import { useStudioUiStore } from "@/studio/stores/studio-ui-store";
import { takeFinishedProject } from "@/studio/studio-actions";

const VideoExportDialog = lazy(() =>
  import("@/studio/components/VideoExportDialog").then((m) => ({
    default: m.VideoExportDialog,
  }))
);

const useRecorderHotkeys = (): void => {
  useEffect(() => {
    const isMac = isMacPlatform();
    const onKeyDown = (event: KeyboardEvent): void => {
      const action = recorderHotkeyAction(
        event,
        recorderStore.getState().phase,
        isMac
      );
      if (!action) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const store = recorderStore.getState();
      switch (action) {
        case "open":
          useStudioUiStore.getState().openRecorder();
          break;
        case "stop":
          stopRecordingWithFeedback().catch(logRecorderFailure("stop"));
          break;
        case "pause":
          store.pause().catch(logRecorderFailure("pause"));
          break;
        case "resume":
          store.resume().catch(logRecorderFailure("resume"));
          break;
        default:
          break;
      }
    };
    // Capture phase: the shortcut works even when a text field has focus.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
};

export const StudioHost = () => {
  const recorderOpen = useStudioUiStore((state) => state.recorderOpen);
  const setRecorderOpen = useStudioUiStore((state) => state.setRecorderOpen);
  const exportRequest = useStudioUiStore((state) => state.exportRequest);
  const closeExport = useStudioUiStore((state) => state.closeExport);

  useRecorderHotkeys();

  // The gallery and the tab restore both read the library.
  useEffect(() => {
    useRecordingsStore
      .getState()
      .load()
      .catch(() => undefined);
  }, []);

  return (
    <>
      <RecorderDialog
        onOpenChange={setRecorderOpen}
        onRecorded={(_projectId, projectDir, project) => {
          takeFinishedProject(projectDir, project).catch(() => undefined);
        }}
        open={recorderOpen}
      />
      <RecordingBar />
      {exportRequest ? (
        <Suspense fallback={null}>
          <VideoExportDialog onClose={closeExport} request={exportRequest} />
        </Suspense>
      ) : null}
    </>
  );
};
