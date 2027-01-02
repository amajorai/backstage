// Renders the studio's app-level pieces ONCE near the root of the main
// window: the recording bar, the video export dialog and the recorder
// shortcuts, and apart from them the record dialog. Every entry point (Record
// button, menus, command palette, shortcut) only flips state in
// `studio-ui-store`.

import { lazy, Suspense, useEffect } from "react";
import { deferredDialog } from "@/components/shared/deferred-dialog";
import { WindowDialogs } from "@/components/shared/window-dialogs";
import { logger } from "@/lib/logger";
import { useRecordingsStore } from "@/stores/use-recordings-store";
import { captureShowsCountdown } from "@/studio/capture-bridge/capture-bridge-store";
import { useCaptureBridge } from "@/studio/capture-bridge/use-capture-bridge";
import { onRecorderHotkey } from "@/studio/lib/native";
import { RecordingBar } from "@/studio/recorder/RecordingBar";
import {
  logRecorderFailure,
  stopRecordingWithFeedback,
} from "@/studio/recorder/recorder-actions";
import {
  globalHotkeyAction,
  isMacPlatform,
  isRecorderShortcut,
  type RecorderHotkeyAction,
  recorderHotkeyAction,
} from "@/studio/recorder/recorder-hotkeys";
import { opensRecorderDialog } from "@/studio/recorder/recorder-phase";
import { startReadingQueue } from "@/studio/references/reading-queue";
import { recorderStore } from "@/studio/stores/recorder-store";
import { useStudioUiStore } from "@/studio/stores/studio-ui-store";
import { takeNewVideo } from "@/studio/studio-actions";

const VideoExportDialog = lazy(() =>
  import("@/studio/components/VideoExportDialog").then((m) => ({
    default: m.VideoExportDialog,
  }))
);

// Closed at the start, so its code comes after the first screen.
const RecorderDialog = deferredDialog(() =>
  import("@/studio/recorder/recorder-dialog").then((m) => m.RecorderDialog)
);

/** Runs a recorder shortcut, the same way for in-app and system-wide keys. */
const runRecorderAction = (action: RecorderHotkeyAction): void => {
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
    case "cancelCountdown":
      store.cancelCountdown().catch(logRecorderFailure("cancel countdown"));
      break;
    default:
      break;
  }
};

const useRecorderHotkeys = (): void => {
  useEffect(() => {
    const isMac = isMacPlatform();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isRecorderShortcut(event, isMac)) {
        return;
      }
      // Swallowed in every phase, so the webview never hard-reloads on
      // Ctrl+Shift+R (a second press while the take is being saved).
      event.preventDefault();
      event.stopPropagation();
      const action = recorderHotkeyAction(
        event,
        recorderStore.getState().phase,
        isMac
      );
      if (action) {
        runRecorderAction(action);
      }
    };
    // Capture phase: the shortcut works even when a text field has focus.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // System-wide keys: Rust registers them while a take runs and emits each
  // press, also when another app has focus.
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;
    onRecorderHotkey((event) => {
      const action = globalHotkeyAction(
        event.key,
        recorderStore.getState().phase
      );
      if (action) {
        runRecorderAction(action);
      }
    })
      .then((stop) => {
        if (disposed) {
          stop();
        } else {
          unlisten = stop;
        }
      })
      // Outside Tauri (tests, browser preview) there is no event bus.
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
};

/**
 * Brings the record dialog up for a countdown that began without it
 * (Restart on the recording bar), so the countdown is seen and can be
 * cancelled; the dialog closes itself when recording begins. A countdown
 * the capture toolbar shows (started there or by the record shortcut)
 * needs no dialog.
 */
const useCountdownDialog = (): void => {
  useEffect(
    () =>
      recorderStore.subscribe((state, previous) => {
        const ui = useStudioUiStore.getState();
        if (
          !ui.recorderOpen &&
          opensRecorderDialog(previous.phase, state.phase) &&
          !captureShowsCountdown()
        ) {
          ui.openRecorder();
        }
      }),
    []
  );
};

/**
 * Takes every finished recording into the library, whether it was started
 * from the record dialog, the recording bar or the capture toolbar.
 */
const useFinishedRecordings = (): void => {
  useEffect(
    () =>
      recorderStore.getState().onRecorded((output) => {
        takeNewVideo(output.projectDir, output.project).catch(() => undefined);
      }),
    []
  );
};

/**
 * The record dialog, over the whole window: a take that is saved opens its
 * editor tab under it. It stands before the toasts, so those show over it.
 */
export const RecorderDialogHost = () => {
  const recorderOpen = useStudioUiStore((state) => state.recorderOpen);
  const setRecorderOpen = useStudioUiStore((state) => state.setRecorderOpen);
  return (
    <WindowDialogs>
      <RecorderDialog onOpenChange={setRecorderOpen} open={recorderOpen} />
    </WindowDialogs>
  );
};

export const StudioHost = () => {
  const exportRequest = useStudioUiStore((state) => state.exportRequest);
  const closeExport = useStudioUiStore((state) => state.closeExport);

  useRecorderHotkeys();
  useCountdownDialog();
  useCaptureBridge();
  useFinishedRecordings();

  // The gallery and the tab restore both read the library.
  useEffect(() => {
    useRecordingsStore
      .getState()
      .load()
      .catch(() => undefined);
  }, []);

  // Goes on with the reference videos that were not read yet.
  useEffect(() => {
    startReadingQueue();
    // Not with the app's first code: it brings the AI providers along.
    import("@/studio/references/links/watch-queue")
      .then(({ startWatchQueue }) => startWatchQueue())
      .catch((error) => {
        logger.error({ err: error }, "[References] Links could not go on");
      });
  }, []);

  return (
    <>
      <RecordingBar />
      {exportRequest ? (
        <Suspense fallback={null}>
          <VideoExportDialog onClose={closeExport} request={exportRequest} />
        </Suspense>
      ) : null}
    </>
  );
};
