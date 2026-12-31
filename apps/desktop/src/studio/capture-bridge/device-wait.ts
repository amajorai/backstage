// The wait for the chosen camera and microphone before a take that starts
// from the toolbar, the overlay or a shortcut.

import type { StoreApi } from "zustand";
import { missingDeviceNotice } from "@/studio/stores/recorder-store/setup";
import type { RecorderState } from "@/studio/stores/recorder-store/types";

/** Longest wait for the camera and microphone before the start is refused. */
const DEVICE_WAIT_MS = 4000;

const devicesSettled = (state: RecorderState): boolean =>
  !(state.cameraPending || state.microphonePending);

const settled = (
  store: StoreApi<RecorderState>,
  waitMs: number
): Promise<void> =>
  new Promise((resolve) => {
    if (devicesSettled(store.getState())) {
      resolve();
      return;
    }
    const done = (): void => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const timer = setTimeout(done, waitMs);
    const unsubscribe = store.subscribe((state) => {
      if (devicesSettled(state)) {
        done();
      }
    });
  });

/**
 * Tries the devices again that failed before, waits until every chosen one
 * is open or failed, and resolves why the take cannot have them all, as a
 * sentence, or null. Without a chosen device it resolves null at once.
 */
export const waitForDevices = async (
  store: StoreApi<RecorderState>,
  waitMs = DEVICE_WAIT_MS
): Promise<string | null> => {
  store.getState().retryDevices();
  await settled(store, waitMs);
  return missingDeviceNotice(store.getState());
};
