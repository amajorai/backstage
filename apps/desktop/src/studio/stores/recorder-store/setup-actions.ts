// The record dialog's actions: open and close it, and the setup choices.

import type { RecorderContext } from "@/studio/stores/recorder-store/context";
import type { DeviceControl } from "@/studio/stores/recorder-store/devices";
import type { RecorderState } from "@/studio/stores/recorder-store/types";

export type SetupActions = Pick<
  RecorderState,
  | "openSetup"
  | "closeSetup"
  | "setTarget"
  | "setFps"
  | "setCountdownSeconds"
  | "setCameraDeviceId"
  | "setMicrophoneDeviceId"
  | "setSystemAudio"
>;

export const createSetupActions = (
  { set, get, move }: RecorderContext,
  { acquireDevice, releaseDevices }: DeviceControl
): SetupActions => ({
  openSetup: () => {
    if (!move("open")) {
      return;
    }
    set({ error: null });
    acquireDevice("camera").catch(() => undefined);
    acquireDevice("microphone").catch(() => undefined);
  },
  closeSetup: () => {
    if (get().phase === "countdown") {
      return;
    }
    if (move("close")) {
      releaseDevices();
      set({ error: null, cameraError: null, microphoneError: null });
    }
  },
  setTarget: (target) => set({ target }),
  setFps: (fps) => set({ fps }),
  setCountdownSeconds: (countdownSeconds) => set({ countdownSeconds }),
  setCameraDeviceId: (cameraDeviceId) => {
    if (cameraDeviceId === get().cameraDeviceId) {
      return;
    }
    set({ cameraDeviceId });
    acquireDevice("camera").catch(() => undefined);
  },
  setMicrophoneDeviceId: (microphoneDeviceId) => {
    if (microphoneDeviceId === get().microphoneDeviceId) {
      return;
    }
    set({ microphoneDeviceId });
    acquireDevice("microphone").catch(() => undefined);
  },
  setSystemAudio: (systemAudio) => set({ systemAudio }),
});
