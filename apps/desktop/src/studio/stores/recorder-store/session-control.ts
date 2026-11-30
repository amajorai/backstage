// Internal steps the recorder's session actions share: stopping the webview
// recorders, cancelling a take, failing, the countdown and the recorded event.

import type { FinishRecordingOutput } from "@/studio/recorder/finish-recording";
import { transition } from "@/studio/recorder/recorder-phase";
import type { WebviewTracks } from "@/studio/recorder/use-webview-tracks";
import type { RecorderContext } from "@/studio/stores/recorder-store/context";
import type { DeviceControl } from "@/studio/stores/recorder-store/devices";
import {
  COUNTDOWN_TICK_MS,
  SESSION_RESET,
} from "@/studio/stores/recorder-store/helpers";

export interface SessionControl {
  /** Stops the webview recorders and returns their outcomes. */
  stopTracks: () => ReturnType<WebviewTracks["stop"]>;
  /**
   * Stops the recorders and cancels the Rust session for a restart. The
   * camera and microphone streams are kept for the next take. Resolves the
   * cancel error, or null.
   */
  cancelTake: () => Promise<unknown>;
  fail: (message: string) => Promise<void>;
  notifyRecorded: (output: FinishRecordingOutput) => void;
  runCountdown: (seconds: number, token: number) => Promise<void>;
}

export const createSessionControl = (
  { set, get, deps, runtime }: RecorderContext,
  devices: DeviceControl
): SessionControl => {
  const stopTracks = async () => {
    const running = runtime.tracks;
    runtime.tracks = null;
    return running ? await running.stop() : [];
  };

  const cancelTake = async (): Promise<unknown> => {
    await stopTracks();
    try {
      await deps.cancelRecording();
      return null;
    } catch (error) {
      return error ?? new Error("Unknown error");
    }
  };

  const fail = async (message: string): Promise<void> => {
    runtime.sessionToken += 1;
    await stopTracks();
    devices.releaseDevices();
    if (transition(get().phase, "fail") !== null) {
      set({ ...SESSION_RESET, phase: "error", error: message });
    } else {
      set({ error: message });
    }
  };

  const notifyRecorded = (output: FinishRecordingOutput): void => {
    for (const listener of runtime.recordedListeners) {
      listener(output);
    }
  };

  const runCountdown = async (
    seconds: number,
    token: number
  ): Promise<void> => {
    for (let left = seconds; left > 0; left--) {
      if (token !== runtime.sessionToken) {
        return;
      }
      set({ countdownRemaining: left });
      await deps.sleep(COUNTDOWN_TICK_MS);
    }
    if (token === runtime.sessionToken) {
      set({ countdownRemaining: 0 });
    }
  };

  return { stopTracks, cancelTake, fail, notifyRecorded, runCountdown };
};
