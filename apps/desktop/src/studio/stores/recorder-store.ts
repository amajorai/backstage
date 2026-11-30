// The screen recorder session. One global store is right here: the app has at
// most one recording session at a time (Rust enforces it too).
//
// The store owns:
// - the setup choices (target, fps, devices, countdown),
// - the camera and microphone MediaStreams. They are opened when the record
//   dialog opens (`openSetup`) or a device choice changes, handed over to the
//   recording without reopening, and stopped on close, cancel, stop, discard
//   and every error path (`releaseDevices`). Nothing else keeps a reference,
//   so no camera or microphone stays open by accident,
// - the webview track recorders of the running session,
// - the live `RecordingStatus` from Rust (`connect` subscribes once).
//
// Phases and their legal moves are in `recorder/recorder-phase.ts`. Every
// native call goes through `RecorderDeps`, so the tests drive the whole flow
// with fakes (`__tests__/recorder-store-fixtures.ts`). The parts live in
// `recorder-store/`: the dialog and its devices (setup.ts), the running take
// (session.ts) and the native events (native-status.ts).

import { createStore, type StoreApi, useStore } from "zustand";
import {
  cancelRecording,
  onRecordingStatus,
  onSystemAudioLost,
  pauseRecording,
  resumeRecording,
  startRecording,
  stopRecording,
} from "@/studio/lib/native";
import { finishRecording } from "@/studio/recorder/finish-recording";
import { startWebviewTracks } from "@/studio/recorder/use-webview-tracks";
import {
  createRecorderContext,
  SESSION_RESET,
} from "@/studio/stores/recorder-store/context";
import { createStatusActions } from "@/studio/stores/recorder-store/native-status";
import { createRecorderSession } from "@/studio/stores/recorder-store/session";
import { createRecorderSetup } from "@/studio/stores/recorder-store/setup";
import type {
  RecorderDeps,
  RecorderState,
} from "@/studio/stores/recorder-store/types";

// Kept at this path for the branches in flight that import these names here.
export { SYSTEM_DEFAULT_DEVICE } from "@/studio/stores/recorder-store/setup";
export type {
  CountdownSeconds,
  RecorderDeps,
  RecorderFps,
} from "@/studio/stores/recorder-store/types";

/** The real native calls. Tests pass fakes instead. */
const defaultRecorderDeps: RecorderDeps = {
  startRecording,
  pauseRecording,
  resumeRecording,
  stopRecording,
  cancelRecording,
  onRecordingStatus,
  onSystemAudioLost,
  getUserMedia: (constraints) =>
    navigator.mediaDevices.getUserMedia(constraints),
  startWebviewTracks: (options) => startWebviewTracks(options),
  finishRecording: (input) => finishRecording(input),
  now: () => Date.now(),
  sleep: (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    }),
};

export const createRecorderStore = (
  deps: RecorderDeps = defaultRecorderDeps
): StoreApi<RecorderState> =>
  createStore<RecorderState>()((set, get) => {
    const ctx = createRecorderContext(set, get, deps);
    const setup = createRecorderSetup(ctx);
    const session = createRecorderSession(ctx, setup);

    return {
      phase: "idle",
      target: null,
      fps: 60,
      cameraDeviceId: null,
      microphoneDeviceId: null,
      countdownSeconds: 3,
      systemAudio: false,
      cameraStream: null,
      microphoneStream: null,
      cameraPending: false,
      microphonePending: false,
      cameraError: null,
      microphoneError: null,
      error: null,
      ...SESSION_RESET,

      ...setup.actions,
      ...session.actions,
      ...createStatusActions(ctx, setup, session),
    };
  });

/** The app's one recorder. */
export const recorderStore = createRecorderStore();

/**
 * Subscribes to a slice of the recorder state. Return stored values or
 * primitives from the selector, not new objects.
 */
export const useRecorder = <T>(selector: (state: RecorderState) => T): T =>
  useStore(recorderStore, selector);
