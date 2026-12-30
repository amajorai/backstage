// Install on the way out: while a downloaded update waits and this install
// needs no prompt, closing the main window first gives the update flow a
// moment to install. The listener exists only then, so a normal quit never
// passes through here. A close that only leaves Backstage in the tray
// installs nothing and keeps the window. On a real quit the handler never
// cancels the close: whatever happens (an error, a slow step, the install
// not starting), the window closes once it returns.

import {
  type CloseRequestedEvent,
  getCurrentWindow,
} from "@tauri-apps/api/window";
import { logger } from "@/lib/logger";
import { requestQuit } from "@/lib/updates/update-runner";
import { readyVersion, useUpdateStore } from "@/lib/updates/update-store";
import { closeQuits } from "@/studio/lib/capture-native";

let unlisten: (() => void) | null = null;
let arming: Promise<void> | null = null;
let quitting: Promise<void> | null = null;

const onClose = async (event: CloseRequestedEvent): Promise<void> => {
  const quits = await closeQuits().catch(() => true);
  if (!quits) {
    event.preventDefault();
    return;
  }
  try {
    // A second close while the first one runs waits for the same work.
    quitting ??= requestQuit();
    await quitting;
  } catch (error) {
    logger.warn({ err: error }, "[Updater] Quit install skipped");
  }
};

const arm = (): void => {
  if (unlisten || arming) {
    return;
  }
  arming = getCurrentWindow()
    .onCloseRequested(onClose)
    .then((stop) => {
      unlisten = stop;
    })
    .catch((error: unknown) => {
      logger.warn({ err: error }, "[Updater] Could not watch the close");
    })
    .finally(() => {
      arming = null;
      // The update may have gone in the meantime.
      sync();
    });
};

const disarm = (): void => {
  if (arming) {
    return;
  }
  unlisten?.();
  unlisten = null;
};

/** Listens for the close exactly while an install on quit is possible. */
function sync(): void {
  const { phase, installInfo } = useUpdateStore.getState();
  const wanted = readyVersion(phase) !== null && installInfo?.silent === true;
  if (wanted) {
    arm();
  } else if (phase.status !== "installing") {
    disarm();
  }
}

/** Starts following the update store; returns the function that stops. */
export const watchQuitInstall = (): (() => void) => {
  sync();
  const stop = useUpdateStore.subscribe(sync);
  return () => {
    stop();
    unlisten?.();
    unlisten = null;
  };
};
