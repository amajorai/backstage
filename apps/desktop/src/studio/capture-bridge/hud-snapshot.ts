// Builds the `capture-hud-state` snapshot from the recorder store and the
// bridge's own state. Pure: covered by `__tests__/hud-snapshot.test.ts`.

import type { CaptureHudState, HudHotkeyLabels } from "@/capture/protocol";
import { shortcutLabel } from "@/capture/shortcuts";
import type {
  CaptureSettings,
  CaptureShortcutKey,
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
import type { RecorderState } from "@/studio/stores/recorder-store/types";

export type SnapshotRecorder = Pick<
  RecorderState,
  | "phase"
  | "target"
  | "fps"
  | "countdownRemaining"
  | "cameraDeviceId"
  | "microphoneDeviceId"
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

export interface SnapshotInput {
  recorder: SnapshotRecorder;
  mode: OverlayMode;
  displays: CaptureDisplay[];
  systemAudioSupported: boolean;
  /** Why the last start from the toolbar did not happen, as a sentence. */
  readinessNotice: string | null;
  toolbarRequest: number;
  cameras: DeviceOption[];
  microphones: DeviceOption[];
  /** null until Rust answered (or outside Tauri). */
  settings: CaptureSettings | null;
  nowMs: number;
  isMac: boolean;
}

/** The label of a capture shortcut, "" when shortcuts are off or it is unbound. */
export const captureShortcutLabel = (
  settings: CaptureSettings | null,
  key: CaptureShortcutKey,
  isMac: boolean
): string =>
  settings?.shortcutsEnabled
    ? shortcutLabel(settings.shortcuts[key], isMac)
    : "";

const hotkeyLabels = (input: SnapshotInput): HudHotkeyLabels => {
  const { settings, isMac } = input;
  const bar = recordingBarHotkeyLabels(
    recorderHotkeyLabels(isMac),
    input.recorder.session?.hotkeys
  );
  const record = captureShortcutLabel(settings, "record", isMac);
  return {
    pause: bar.pause,
    // The permanent record key stops a take; the recording-time stop key
    // is not registered next to it.
    stop: record || bar.stop,
    record,
    toggleToolbar: captureShortcutLabel(settings, "toggleToolbar", isMac),
    screenshotArea: captureShortcutLabel(settings, "screenshotArea", isMac),
    screenshotDisplay: captureShortcutLabel(
      settings,
      "screenshotDisplay",
      isMac
    ),
  };
};

const noticeOf = (input: SnapshotInput): string | null => {
  const { recorder } = input;
  const sentences = [
    recorder.phase === "error" ? recorder.error : null,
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
    showPreview: input.settings?.showPreview ?? true,
    toolbarRequest: input.toolbarRequest,
  };
};
