// Builds the `capture-hud-state` snapshot from the recorder store and the
// bridge's own state. Pure: covered by `__tests__/hud-snapshot.test.ts`.

import type { CaptureHudState, HudHotkeyLabels } from "@/capture/protocol";
import { shortcutLabel } from "@/capture/shortcuts";
import type {
  CaptureSettingsReport,
  CaptureShortcutKey,
  DisplayChoice,
  OverlayMode,
} from "@/studio/lib/capture-native";
import type { CaptureDisplay } from "@/studio/lib/native";
import {
  recorderHotkeyLabels,
  recordingBarHotkeyLabels,
  unavailableHotkeyNotice,
} from "@/studio/recorder/recorder-hotkeys";
import { headTrimMs, isDroppingFrames } from "@/studio/recorder/recording-math";
import type { DeviceOption } from "@/studio/recorder/use-media-devices";
import { takeDeviceNotice } from "@/studio/stores/recorder-store/setup";
import type { RecorderState } from "@/studio/stores/recorder-store/types";

export type SnapshotRecorder = Pick<
  RecorderState,
  | "phase"
  | "target"
  | "fps"
  | "countdownRemaining"
  | "cameraDeviceId"
  | "microphoneDeviceId"
  | "cameraStream"
  | "microphoneStream"
  | "cameraError"
  | "microphoneError"
  | "systemAudio"
  | "status"
  | "statusReceivedAtMs"
  | "session"
  | "countdownEndEpochMs"
  | "dropped"
  | "actionError"
  | "systemAudioNotice"
  | "error"
>;

/** The capture settings and which of the shortcuts work. */
export type ShortcutReport = Pick<
  CaptureSettingsReport,
  "settings" | "availability"
>;

export interface SnapshotInput {
  recorder: SnapshotRecorder;
  mode: OverlayMode;
  displays: CaptureDisplay[];
  /** null until Rust answered (or outside Tauri). */
  displayChoice: DisplayChoice | null;
  /** The system-wide key asked to delete the running take. */
  askDiscard: boolean;
  systemAudioSupported: boolean;
  /** Why the last start from the toolbar did not happen, as a sentence. */
  readinessNotice: string | null;
  toolbarRequest: number;
  cameras: DeviceOption[];
  microphones: DeviceOption[];
  /** null until Rust answered (or outside Tauri). */
  report: ShortcutReport | null;
  nowMs: number;
  isMac: boolean;
}

/**
 * The label of a capture shortcut, "" when pressing it does nothing: the
 * shortcuts are off, it is unbound, or another app holds it.
 */
export const captureShortcutLabel = (
  report: ShortcutReport | null,
  key: CaptureShortcutKey,
  isMac: boolean
): string =>
  report?.settings.shortcutsEnabled && report.availability[key].available
    ? shortcutLabel(report.settings.shortcuts[key] ?? "", isMac)
    : "";

const hotkeyLabels = (input: SnapshotInput): HudHotkeyLabels => {
  const { report, isMac } = input;
  const held = input.recorder.session?.hotkeys;
  const bar = recordingBarHotkeyLabels(recorderHotkeyLabels(isMac), held);
  const record = captureShortcutLabel(report, "record", isMac);
  return {
    pause: bar.pause,
    // The running take's own stop key; without one the permanent record key
    // stops a take too.
    stop: held?.stop.available ? held.stop.label : record || bar.stop,
    cancel: held?.cancel.available ? held.cancel.label : "",
    record,
    toggleToolbar: captureShortcutLabel(report, "toggleToolbar", isMac),
    screenshotArea: captureShortcutLabel(report, "screenshotArea", isMac),
    screenshotDisplay: captureShortcutLabel(report, "screenshotDisplay", isMac),
    screenshotWindow: captureShortcutLabel(report, "screenshotWindow", isMac),
  };
};

const noticeOf = (input: SnapshotInput): string | null => {
  const { recorder } = input;
  const sentences = [
    recorder.phase === "error" ? recorder.error : null,
    recorder.status?.captureLost,
    takeDeviceNotice(recorder),
    input.readinessNotice,
    recorder.systemAudioNotice,
    unavailableHotkeyNotice(
      recorderHotkeyLabels(input.isMac),
      recorder.session?.hotkeys
    ),
  ].filter((text): text is string => Boolean(text));
  return sentences.length > 0 ? sentences.join(" ") : null;
};

export const buildHudState = (input: SnapshotInput): CaptureHudState => {
  const { recorder } = input;
  const headMs = recorder.session
    ? headTrimMs(
        recorder.countdownEndEpochMs,
        recorder.session.startedAtEpochMs,
        Number.POSITIVE_INFINITY
      )
    : 0;
  return {
    phase: recorder.phase,
    mode: input.mode,
    target: recorder.target,
    fps: recorder.fps,
    countdownRemaining: recorder.countdownRemaining,
    cameras: input.cameras,
    microphones: input.microphones,
    cameraDeviceId: recorder.cameraDeviceId,
    microphoneDeviceId: recorder.microphoneDeviceId,
    microphoneLive: recorder.microphoneStream !== null,
    systemAudio: recorder.systemAudio,
    systemAudioSupported: input.systemAudioSupported,
    elapsed: {
      statusElapsedMs: recorder.status?.elapsedMs ?? 0,
      receivedAtMs: recorder.statusReceivedAtMs,
      running:
        recorder.phase === "recording" &&
        recorder.status?.phase === "recording",
      headMs,
    },
    droppingFrames: isDroppingFrames(recorder.dropped, input.nowMs),
    actionError: recorder.actionError,
    notice: noticeOf(input),
    hotkeys: hotkeyLabels(input),
    displays: input.displays,
    displayChoice: input.displayChoice,
    askDiscard: input.askDiscard,
    showPreview: input.report?.settings.showPreview ?? true,
    toolbarRequest: input.toolbarRequest,
  };
};
