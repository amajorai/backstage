// The native status side of the recorder store: status and system audio
// events from Rust, the recorded listeners, connect and teardown.

import { eventFromNativePhase } from "@/studio/recorder/recorder-phase";
import { trackDroppedFrames } from "@/studio/recorder/recording-math";
import type { RecorderContext } from "@/studio/stores/recorder-store/context";
import type { DeviceControl } from "@/studio/stores/recorder-store/devices";
import type { SessionControl } from "@/studio/stores/recorder-store/session-control";
import type { RecorderState } from "@/studio/stores/recorder-store/types";

export type StatusActions = Pick<
  RecorderState,
  "applyStatus" | "applySystemAudioLost" | "onRecorded" | "connect" | "teardown"
>;

export const createStatusActions = (
  { set, get, deps, runtime, move }: RecorderContext,
  { releaseDevices }: DeviceControl,
  { fail }: SessionControl
): StatusActions => ({
  applyStatus: (status) => {
    const now = deps.now();
    set({
      status,
      statusReceivedAtMs: now,
      dropped: trackDroppedFrames(get().dropped, status.droppedFrames, now),
    });
    const event = eventFromNativePhase(get().phase, status.phase);
    if (event === "pause") {
      runtime.tracks?.pause();
      move("pause");
    } else if (event === "resume") {
      runtime.tracks?.resume();
      move("resume");
    } else if (event === "fail") {
      fail(
        "The recording stopped unexpectedly. The screen capture ended on its own, for example because the display was disconnected."
      ).catch(() => undefined);
    }
  },

  applySystemAudioLost: (message) => {
    // Only a running take can lose its system audio; a late event after
    // stop or discard finds no session and is ignored.
    if (get().session) {
      set({ systemAudioNotice: message });
    }
  },

  onRecorded: (listener) => {
    runtime.recordedListeners.add(listener);
    return () => {
      runtime.recordedListeners.delete(listener);
    };
  },

  connect: async () => {
    if (runtime.unlisten || runtime.connecting) {
      return await (runtime.connecting ?? Promise.resolve());
    }
    runtime.connecting = (async () => {
      try {
        const stopListening = await deps.onRecordingStatus((status) =>
          get().applyStatus(status)
        );
        runtime.unlisten = stopListening;
        runtime.unlistenSystemAudio = await deps.onSystemAudioLost((message) =>
          get().applySystemAudioLost(message)
        );
      } catch {
        // Outside Tauri (tests, browser preview) there is no event bus.
      } finally {
        runtime.connecting = null;
      }
    })();
    await runtime.connecting;
  },

  teardown: () => {
    runtime.unlisten?.();
    runtime.unlisten = null;
    runtime.unlistenSystemAudio?.();
    runtime.unlistenSystemAudio = null;
    if (get().phase === "setup" || get().phase === "idle") {
      releaseDevices();
    }
  },
});
