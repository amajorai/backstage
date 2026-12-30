import { logger } from "@/lib/logger";
import { captureShortcutsPause } from "@/studio/lib/capture-native";

// One call after the other: moving from one field to the next resumes and
// pauses at once, and the last call has to win.
let queue: Promise<void> = Promise.resolve();

const send = (paused: boolean): void => {
  queue = queue
    .then(() => captureShortcutsPause(paused))
    .catch((err: unknown) => {
      logger.warn({ err, paused }, "[capture] Pausing the shortcuts failed");
    });
};

/**
 * Lets go of the system-wide shortcuts so a field can record one of them.
 * Returns the function that registers them again.
 */
export const pauseCaptureShortcuts = (): (() => void) => {
  send(true);
  return () => send(false);
};
