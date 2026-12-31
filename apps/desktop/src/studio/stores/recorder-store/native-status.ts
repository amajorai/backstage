// The native status side of the recorder store: status and system audio
// events from Rust, the recorded listeners, connect and teardown.

import { eventFromNativePhase } from "@/studio/recorder/recorder-phase";
import { trackDroppedFrames } from "@/studio/recorder/recording-math";
import type { RecorderContext } from "@/studio/stores/recorder-store/context";
import { restoreTake } from "@/studio/stores/recorder-store/restore";
import type { RecorderSession } from "@/studio/stores/recorder-store/session";
import type { RecorderSetup } from "@/studio/stores/recorder-store/setup";
import type { RecorderState } from "@/studio/stores/recorder-store/types";

export type StatusActions = Pick<
  RecorderState,
  "applyStatus" | "applySystemAudioLost" | "onRecorded" | "connect" | "teardown"
>;

const createApplyStatus =
  (
    ctx: RecorderContext,
    setup: RecorderSetup,
    { fail }: RecorderSession
  ): RecorderState["applyStatus"] =>
  (status) => {
    const { set, get, deps, follow } = ctx;
    restoreTake(ctx, setup, status);
    const now = deps.now();
    set({
      status,
      statusReceivedAtMs: now,
      dropped: trackDroppedFrames(get().dropped, status.droppedFrames, now),
    });
    const event = eventFromNativePhase(get().phase, status.phase);
    if (event === "pause" || event === "resume") {
      follow(event);
    } else if (event === "fail") {
      fail(
        "The recording stopped unexpectedly. The screen capture ended on its own, for example because the display was disconnected."
      ).catch(() => undefined);
    }
  };

export const createStatusActions = (
  ctx: RecorderContext,
  setup: RecorderSetup,
  session: RecorderSession
): StatusActions => {
  const { set, get, deps, runtime } = ctx;

  /** Listens to Rust. `onEvent` runs before each status is applied. */
  const listen = async (onEvent: () => void): Promise<void> => {
    runtime.unlisten = await deps.onRecordingStatus((status) => {
      onEvent();
      get().applyStatus(status);
    });
    runtime.unlistenSystemAudio = await deps.onSystemAudioLost((message) =>
      get().applySystemAudioLost(message)
    );
  };

  /**
   * Listens first and then asks, so no change is missed in between. An event
   * is newer than the answer, so after one the answer is not used.
   */
  const listenAndAsk = async (): Promise<void> => {
    let heard = false;
    await listen(() => {
      heard = true;
    });
    const status = await deps.recordingStatus();
    // Only a take to take over counts: a take of this page has its events.
    if (!heard && status.session && runtime.sessionToken === 0) {
      get().applyStatus(status);
    }
  };

  return {
    applyStatus: createApplyStatus(ctx, setup, session),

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
          await listenAndAsk();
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
        setup.releaseDevices();
      }
    },
  };
};
