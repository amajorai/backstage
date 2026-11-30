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
// with fakes (`__tests__/recorder-store.test.ts`).
//
// The parts live in `recorder-store/`: types, default deps, helpers, the
// shared context, devices, and the setup, session and status actions.

import { createStore, type StoreApi, useStore } from "zustand";
import {
  createRecorderContext,
  createRecorderRuntime,
} from "@/studio/stores/recorder-store/context";
import { defaultRecorderDeps } from "@/studio/stores/recorder-store/deps";
import { createDeviceControl } from "@/studio/stores/recorder-store/devices";
import { SESSION_RESET } from "@/studio/stores/recorder-store/helpers";
import { createSessionActions } from "@/studio/stores/recorder-store/session-actions";
import { createSessionControl } from "@/studio/stores/recorder-store/session-control";
import { createSetupActions } from "@/studio/stores/recorder-store/setup-actions";
import { createStatusActions } from "@/studio/stores/recorder-store/status-actions";
import type {
  RecorderDeps,
  RecorderState,
} from "@/studio/stores/recorder-store/types";

export { defaultRecorderDeps } from "@/studio/stores/recorder-store/deps";
export {
  COUNTDOWN_CHOICES,
  SYSTEM_DEFAULT_DEVICE,
  stopStream,
} from "@/studio/stores/recorder-store/helpers";
export type {
  CountdownSeconds,
  RecorderDeps,
  RecorderFps,
  RecorderState,
} from "@/studio/stores/recorder-store/types";

export const createRecorderStore = (
  deps: RecorderDeps = defaultRecorderDeps
): StoreApi<RecorderState> => {
  const runtime = createRecorderRuntime();

  return createStore<RecorderState>()((set, get) => {
    const ctx = createRecorderContext(set, get, deps, runtime);
    const devices = createDeviceControl(ctx);
    const control = createSessionControl(ctx, devices);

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

      ...createSetupActions(ctx, devices),
      ...createSessionActions(ctx, devices, control),
      ...createStatusActions(ctx, devices, control),
    };
  });
};

/** The app's one recorder. */
export const recorderStore = createRecorderStore();

/**
 * Subscribes to a slice of the recorder state. Return stored values or
 * primitives from the selector, not new objects.
 */
export const useRecorder = <T>(selector: (state: RecorderState) => T): T =>
  useStore(recorderStore, selector);
