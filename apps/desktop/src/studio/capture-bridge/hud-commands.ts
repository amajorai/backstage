// What the main window does for each command of the capture windows and for
// the system-wide recording shortcuts. Every native or app call goes through
// `CaptureCommandDeps`, so `__tests__/hud-commands.test.ts` drives the rules
// with fakes.

import { chosenDisplayId, modeOfTarget } from "@/capture/hud/hud-model";
import type { CaptureHudCommand } from "@/capture/protocol";
import {
  type CaptureBridgeState,
  toolbarOnScreen,
} from "@/studio/capture-bridge/capture-bridge-store";
import type { DisplayChoice, OverlayMode } from "@/studio/lib/capture-native";
import type { CaptureDisplay, CaptureTarget } from "@/studio/lib/native";
import type { RecorderState } from "@/studio/stores/recorder-store/types";

export interface CaptureCommandDeps {
  recorder: () => RecorderState;
  bridge: () => CaptureBridgeState;
  setBridge: (patch: Partial<CaptureBridgeState>) => void;
  /** Sends the snapshot to the capture windows now. */
  publish: () => void;
  /** null when a take can start, else why not as a sentence. */
  checkReadiness: () => Promise<string | null>;
  /**
   * Waits until the camera and microphone chosen are open (or failed). null
   * when the take can have them, else which one is missing as a sentence.
   */
  waitForDevices: () => Promise<string | null>;
  openRecorderDialog: () => void;
  focusMain: () => Promise<void>;
  showToolbar: (focus: boolean) => Promise<void>;
  stop: () => Promise<void>;
  restart: () => Promise<void>;
  discard: () => Promise<void>;
  editScreenshot: (path: string) => Promise<void>;
  overlayHide: () => Promise<void>;
  overlaySetPassthrough: (passthrough: boolean) => Promise<void>;
  /** The display a recording takes now, or null when Rust cannot say. */
  currentDisplay: () => Promise<string | null>;
  /** Remembers the display to record; null when that failed. */
  chooseDisplay: (displayId: string | null) => Promise<DisplayChoice | null>;
  /** Keeps the area for "record the last area again". */
  rememberArea: (
    target: Extract<CaptureTarget, { kind: "region" }>
  ) => Promise<void>;
  /** Re-reads the displays and what this system can capture. */
  refreshSources: () => Promise<void>;
  /** Opens or closes the recorder setup for the HUD's visibility. */
  syncSetup: () => void;
  logFailure: (action: string) => (error: unknown) => void;
}

/** Phases in which a new take may begin. */
const canBegin = (phase: RecorderState["phase"]): boolean =>
  phase === "idle" || phase === "setup" || phase === "error";

/**
 * The take the toolbar would record now, or null when its mode has no
 * usable target yet (a window or an area must be picked first).
 */
export const toolbarTarget = (
  mode: OverlayMode,
  target: CaptureTarget | null,
  displays: readonly CaptureDisplay[]
): CaptureTarget | null => {
  if (mode === "display") {
    if (target?.kind === "display" && displays.length === 0) {
      return target;
    }
    const displayId = chosenDisplayId(displays, target);
    return displayId ? { kind: "display", displayId } : null;
  }
  if (mode === "window") {
    return target?.kind === "window" ? target : null;
  }
  return target?.kind === "region" ? target : null;
};

export interface CaptureCommands {
  run: (command: CaptureHudCommand) => Promise<void>;
  /** The system-wide record key: start, cancel the countdown or stop. */
  recordShortcut: () => Promise<void>;
  /** The system-wide key and the tray menu's "record this display". */
  recordDisplay: (displayId: string) => Promise<void>;
  /** The system-wide key that deletes a take, after a question. */
  cancelRecording: () => Promise<void>;
}

export const createCaptureCommands = (
  deps: CaptureCommandDeps
): CaptureCommands => {
  /** Says on the toolbar why no take began; its devices can be changed there. */
  const refuseTake = async (
    reason: string,
    outline: boolean
  ): Promise<void> => {
    deps.setBridge({ readinessNotice: reason, takeFromCapture: false });
    if (outline) {
      await deps.overlayHide().catch(deps.logFailure("overlay hide"));
    }
    if (!toolbarOnScreen(deps.bridge())) {
      await deps.showToolbar(false).catch(deps.logFailure("toolbar show"));
    }
  };

  /**
   * Starts a take of `target` with the toolbar's devices. A region picked
   * on the overlay keeps its dashed outline there, click-through.
   */
  const startTake = async (
    target: CaptureTarget,
    outline: boolean
  ): Promise<void> => {
    if (!canBegin(deps.recorder().phase)) {
      return;
    }
    const notReady = await deps.checkReadiness();
    if (notReady) {
      deps.setBridge({ readinessNotice: notReady });
      if (outline) {
        await deps.overlayHide().catch(deps.logFailure("overlay hide"));
      }
      // The record dialog shows the setup that is missing.
      deps.openRecorderDialog();
      await deps.focusMain().catch(deps.logFailure("focus"));
      return;
    }
    deps.setBridge({
      readinessNotice: null,
      takeFromCapture: true,
      mode: modeOfTarget(target),
    });
    const recorder = deps.recorder();
    recorder.setTarget(target);
    if (recorder.phase !== "setup") {
      recorder.openSetup();
    }
    const missing = await deps.waitForDevices();
    if (!canBegin(deps.recorder().phase)) {
      // Another take began meanwhile, and took the overlay away.
      return;
    }
    if (missing) {
      await refuseTake(missing, outline);
      return;
    }
    if (outline && target.kind === "region") {
      deps.setBridge({ regionOutline: true });
      await deps
        .overlaySetPassthrough(true)
        .catch(deps.logFailure("overlay passthrough"));
    }
    await deps.recorder().start();
  };

  const startToolbarChoice = async (): Promise<void> => {
    const { mode, displays } = deps.bridge();
    const displayId = mode === "display" ? await deps.currentDisplay() : null;
    const target: CaptureTarget | null = displayId
      ? { kind: "display", displayId }
      : toolbarTarget(mode, deps.recorder().target, displays);
    if (target) {
      await startTake(target, false);
    } else {
      await deps.showToolbar(true);
    }
  };

  const setDisplay = async (displayId: string | null): Promise<void> => {
    const displayChoice = await deps.chooseDisplay(displayId);
    if (!displayChoice) {
      return;
    }
    deps.setBridge({ displayChoice });
    if (deps.bridge().mode === "display") {
      const { current } = displayChoice;
      deps.recorder().setTarget({ kind: "display", displayId: current });
    }
  };

  const startPicked = async (target: CaptureTarget): Promise<void> => {
    if (target.kind === "region") {
      if (!canBegin(deps.recorder().phase)) {
        // A take runs or is still being saved, so nothing starts: never leave
        // the overlay on the screen for it.
        await deps.overlayHide();
        return;
      }
      await deps.rememberArea(target).catch(deps.logFailure("last area"));
    }
    await startTake(target, target.kind === "region");
  };

  const run = async (command: CaptureHudCommand): Promise<void> => {
    const recorder = deps.recorder();
    switch (command.type) {
      case "hello":
        deps.publish();
        await deps.refreshSources();
        return;
      case "setTarget":
        recorder.setTarget(command.target);
        if (command.target) {
          deps.setBridge({ mode: modeOfTarget(command.target) });
        }
        return;
      case "setMode":
        deps.setBridge({ mode: command.mode });
        return;
      case "setDisplay":
        await setDisplay(command.displayId);
        return;
      case "setCamera":
        deps.setBridge({ readinessNotice: null });
        recorder.setCameraDeviceId(command.deviceId);
        return;
      case "setMicrophone":
        deps.setBridge({ readinessNotice: null });
        recorder.setMicrophoneDeviceId(command.deviceId);
        return;
      case "setSystemAudio":
        recorder.setSystemAudio(command.on);
        return;
      case "start":
        await startToolbarChoice();
        return;
      case "startWithTarget":
        await startPicked(command.target);
        return;
      case "cancelCountdown":
        await recorder.cancelCountdown();
        return;
      case "pause":
        await recorder.pause();
        return;
      case "resume":
        await recorder.resume();
        return;
      case "stop":
        await deps.stop();
        return;
      case "restart":
        await deps.restart();
        return;
      case "discard":
        deps.setBridge({ askDiscard: false });
        await deps.discard();
        return;
      case "keepTake":
        deps.setBridge({ askDiscard: false });
        return;
      case "openApp":
        await deps.focusMain();
        return;
      case "editScreenshot":
        await deps.editScreenshot(command.path);
        return;
      case "hudPresentation":
        deps.setBridge({ presentation: command.presentation });
        deps.syncSetup();
        return;
      default:
        return;
    }
  };

  /** Ends a countdown or a take that runs, else begins one with `begin`. */
  const stopOr = async (begin: () => Promise<void>): Promise<void> => {
    const recorder = deps.recorder();
    switch (recorder.phase) {
      case "countdown":
        await recorder.cancelCountdown();
        return;
      case "recording":
      case "paused":
        await deps.stop();
        return;
      case "finishing":
        return;
      default:
        await begin();
    }
  };

  const cancelRecording = async (): Promise<void> => {
    const recorder = deps.recorder();
    if (recorder.phase === "countdown") {
      await recorder.cancelCountdown();
      return;
    }
    if (recorder.phase === "recording" || recorder.phase === "paused") {
      deps.setBridge({ askDiscard: true });
      await deps.showToolbar(true);
    }
  };

  return {
    run,
    recordShortcut: () => stopOr(startToolbarChoice),
    recordDisplay: (displayId) =>
      stopOr(() => startTake({ kind: "display", displayId }, false)),
    cancelRecording,
  };
};
