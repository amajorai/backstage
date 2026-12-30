// The main window's half of the capture toolbar, mounted once from
// `StudioHost`. It answers the capture windows (`capture-hud-command`),
// pushes the recorder snapshot to them (`capture-hud-state`, at most once
// per animation frame), follows the HUD's visibility to open and close the
// recorder setup, runs the system-wide recording shortcuts and the tray
// menu's entries, hides the area outline on the overlay when its take ends,
// and brings back takes that an earlier run lost. All of it works while the
// main window is hidden in the tray.

import { useEffect } from "react";
import { onHudCommand, publishHudState, subscribe } from "@/capture/protocol";
import { messageOf } from "@/lib/error-message";
import {
  editScreenshot,
  focusMainWindow,
  logCaptureFailure,
  reportShortcutProblem,
  showCaptureToolbar,
} from "@/studio/capture-bridge/capture-actions";
import {
  toolbarOnScreen,
  useCaptureBridgeStore,
} from "@/studio/capture-bridge/capture-bridge-store";
import { useCaptureSettingsStore } from "@/studio/capture-bridge/capture-settings-store";
import { createCaptureCommands } from "@/studio/capture-bridge/hud-commands";
import { buildHudState } from "@/studio/capture-bridge/hud-snapshot";
import {
  areaRemember,
  type CaptureShortcutPress,
  type DisplayChoice,
  displayChoiceGet,
  displayChoiceSet,
  onCaptureShortcut,
  onDisplayChoice,
  onHudVisibility,
  overlayHide,
  overlaySetPassthrough,
} from "@/studio/lib/capture-native";
import {
  captureCapabilities,
  ffmpegStatus,
  listDisplays,
} from "@/studio/lib/native";
import { captureBlocked } from "@/studio/recorder/CaptureGate";
import {
  discardRecordingWithFeedback,
  restartRecordingWithFeedback,
  stopRecordingWithFeedback,
} from "@/studio/recorder/recorder-actions";
import { isMacPlatform } from "@/studio/recorder/recorder-hotkeys";
import { recoverRecordingsOnStart } from "@/studio/recorder/recover-recordings";
import {
  type MediaDeviceLists,
  useMediaDevices,
} from "@/studio/recorder/use-media-devices";
import { recorderStore, useRecorder } from "@/studio/stores/recorder-store";
import type { RecorderState } from "@/studio/stores/recorder-store/types";
import { useStudioUiStore } from "@/studio/stores/studio-ui-store";

/** Longest wait for the camera and microphone before a take starts anyway. */
const DEVICE_WAIT_MS = 4000;

const devicesSettled = (state: RecorderState): boolean =>
  !(state.cameraPending || state.microphonePending);

const waitForDevices = (): Promise<void> =>
  new Promise((resolve) => {
    if (devicesSettled(recorderStore.getState())) {
      resolve();
      return;
    }
    const done = (): void => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const timer = setTimeout(done, DEVICE_WAIT_MS);
    const unsubscribe = recorderStore.subscribe((state) => {
      if (devicesSettled(state)) {
        done();
      }
    });
  });

const checkReadiness = async (): Promise<string | null> => {
  try {
    const [ffmpeg, capabilities] = await Promise.all([
      ffmpegStatus(),
      captureCapabilities(),
    ]);
    if (ffmpeg.state !== "ready") {
      return "Backstage needs its video tools before it can record. Finish the setup in the window that opened.";
    }
    if (captureBlocked(capabilities)) {
      return (
        capabilities.reason ??
        "Backstage cannot capture the screen yet. Allow screen recording, then try again."
      );
    }
    return null;
  } catch (error) {
    return `The recorder could not start up. ${messageOf(error)}`;
  }
};

const readDisplayChoice = (): Promise<DisplayChoice | null> =>
  displayChoiceGet().catch((error: unknown) => {
    logCaptureFailure("display choice")(error);
    return null;
  });

const refreshSources = async (): Promise<void> => {
  const [displays, displayChoice, capabilities] = await Promise.all([
    listDisplays(),
    readDisplayChoice(),
    captureCapabilities(),
  ]);
  useCaptureBridgeStore.setState({
    displays,
    displayChoice,
    systemAudioSupported: capabilities.systemAudio,
  });
};

/** Opens the recorder setup while the toolbar shows, closes it when it goes. */
const syncSetup = (): void => {
  const bridge = useCaptureBridgeStore.getState();
  const recorder = recorderStore.getState();
  if (toolbarOnScreen(bridge) && recorder.phase === "idle") {
    recorder.connect().catch(logCaptureFailure("recorder connect"));
    recorder.openSetup();
    return;
  }
  if (
    !bridge.hudVisible &&
    recorder.phase === "setup" &&
    !bridge.takeFromCapture &&
    !useStudioUiStore.getState().recorderOpen
  ) {
    recorder.closeSetup();
  }
};

/** Ends what a capture take left behind once it is over (or cancelled). */
const followRecorderPhase = (
  state: RecorderState,
  previous: RecorderState
): void => {
  if (state.phase === previous.phase) {
    return;
  }
  const bridge = useCaptureBridgeStore.getState();
  if (
    bridge.askDiscard &&
    state.phase !== "recording" &&
    state.phase !== "paused"
  ) {
    useCaptureBridgeStore.setState({ askDiscard: false });
  }
  const ended =
    state.phase === "idle" ||
    state.phase === "error" ||
    (state.phase === "setup" && previous.phase === "countdown");
  if (ended && (bridge.takeFromCapture || bridge.regionOutline)) {
    if (bridge.regionOutline) {
      overlayHide()
        .then(() => overlaySetPassthrough(false))
        .catch(logCaptureFailure("overlay hide"));
    }
    useCaptureBridgeStore.setState({
      takeFromCapture: false,
      regionOutline: false,
    });
  }
  // A take started by the shortcut while the toolbar was away: the HUD
  // shows its countdown.
  if (
    state.phase === "countdown" &&
    bridge.takeFromCapture &&
    !toolbarOnScreen(bridge)
  ) {
    showCaptureToolbar(false).catch(logCaptureFailure("toolbar show"));
  }
};

let latestDevices: MediaDeviceLists = {
  cameras: [],
  microphones: [],
  supported: true,
};
let pendingPublish = false;

/** Sends the recorder snapshot to the capture windows now. */
const publishNow = (): void => {
  pendingPublish = false;
  const bridge = useCaptureBridgeStore.getState();
  const state = buildHudState({
    recorder: recorderStore.getState(),
    mode: bridge.mode,
    displays: bridge.displays,
    displayChoice: bridge.displayChoice,
    askDiscard: bridge.askDiscard,
    systemAudioSupported: bridge.systemAudioSupported,
    readinessNotice: bridge.readinessNotice,
    toolbarRequest: bridge.toolbarRequest,
    cameras: latestDevices.cameras,
    microphones: latestDevices.microphones,
    settings: useCaptureSettingsStore.getState().report?.settings ?? null,
    nowMs: Date.now(),
    isMac: isMacPlatform(),
  });
  publishHudState(state).catch(() => undefined);
};

/** Longest wait for an animation frame before a snapshot goes out anyway. */
const FRAME_WAIT_MS = 100;

const publishPending = (): void => {
  if (pendingPublish) {
    publishNow();
  }
};

/**
 * One snapshot per animation frame at most. A minimized main window gets no
 * animation frames, and the HUD must keep ticking while it records, so then
 * the changes of one task go out together instead. A window hidden in the
 * tray may still call itself visible, hence the timer beside the frame.
 */
const schedulePublish = (): void => {
  if (pendingPublish) {
    return;
  }
  pendingPublish = true;
  if (document.visibilityState === "visible") {
    requestAnimationFrame(publishPending);
    setTimeout(publishPending, FRAME_WAIT_MS);
  } else {
    queueMicrotask(publishPending);
  }
};

const commands = createCaptureCommands({
  recorder: () => recorderStore.getState(),
  bridge: () => useCaptureBridgeStore.getState(),
  setBridge: (patch) => useCaptureBridgeStore.setState(patch),
  publish: publishNow,
  checkReadiness,
  waitForDevices,
  openRecorderDialog: () => useStudioUiStore.getState().openRecorder(),
  focusMain: focusMainWindow,
  showToolbar: showCaptureToolbar,
  stop: stopRecordingWithFeedback,
  restart: restartRecordingWithFeedback,
  discard: discardRecordingWithFeedback,
  editScreenshot,
  overlayHide,
  overlaySetPassthrough,
  currentDisplay: async () => (await readDisplayChoice())?.current ?? null,
  chooseDisplay: (displayId) =>
    displayChoiceSet(displayId).catch((error: unknown) => {
      logCaptureFailure("display choice")(error);
      return null;
    }),
  rememberArea: ({ displayId, rect }) => areaRemember(displayId, rect),
  refreshSources: () =>
    refreshSources().catch(logCaptureFailure("capture sources")),
  syncSetup,
  logFailure: logCaptureFailure,
});

/**
 * A shortcut that could not run says why. Without the permission to record
 * the screen, the record dialog comes up: it has the button that opens the
 * system's settings.
 */
const showProblem = async (message: string): Promise<void> => {
  const capabilities = await captureCapabilities().catch(() => null);
  if (capabilities && captureBlocked(capabilities)) {
    useStudioUiStore.getState().openRecorder();
    await focusMainWindow();
    return;
  }
  await reportShortcutProblem(message);
};

/** Runs what a system-wide key or the tray menu asked the recorder for. */
const runShortcut = async (press: CaptureShortcutPress): Promise<void> => {
  switch (press.action) {
    case "record":
      await commands.recordShortcut();
      return;
    case "recordDisplay":
      if (press.displayId) {
        await commands.recordDisplay(press.displayId);
      }
      return;
    case "cancelRecording":
      await commands.cancelRecording();
      return;
    case "problem":
      await showProblem(press.message ?? "Try the shortcut again.");
      return;
    default:
      return;
  }
};

export const useCaptureBridge = (): void => {
  const hudVisible = useCaptureBridgeStore((state) => state.hudVisible);
  // Device names appear once a stream of that kind opened.
  const streamsKey = useRecorder(
    (state) =>
      `${state.cameraStream?.id ?? ""}|${state.microphoneStream?.id ?? ""}`
  );
  const devices = useMediaDevices(hudVisible, streamsKey);

  useEffect(() => {
    latestDevices = devices;
    schedulePublish();
  }, [devices]);

  useEffect(() => {
    useCaptureSettingsStore
      .getState()
      .load()
      .catch(logCaptureFailure("capture settings"));
    recoverRecordingsOnStart().catch(logCaptureFailure("recording recovery"));
    const stops = [
      recorderStore.subscribe((state, previous) => {
        followRecorderPhase(state, previous);
        schedulePublish();
      }),
      useCaptureBridgeStore.subscribe(schedulePublish),
      useCaptureSettingsStore.subscribe(schedulePublish),
      subscribe(
        onHudCommand((command) => {
          commands
            .run(command)
            .catch(logCaptureFailure(`capture command ${command.type}`));
        })
      ),
      subscribe(
        onHudVisibility(({ visible }) => {
          useCaptureBridgeStore.setState(
            visible
              ? { hudVisible: true }
              : { hudVisible: false, presentation: null }
          );
          if (visible) {
            refreshSources().catch(logCaptureFailure("capture sources"));
          }
          syncSetup();
        })
      ),
      subscribe(
        onCaptureShortcut((press) => {
          runShortcut(press).catch(
            logCaptureFailure(`shortcut ${press.action}`)
          );
        })
      ),
      subscribe(
        onDisplayChoice((displayChoice) =>
          useCaptureBridgeStore.setState({ displayChoice })
        )
      ),
    ];
    schedulePublish();
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  }, []);
};
