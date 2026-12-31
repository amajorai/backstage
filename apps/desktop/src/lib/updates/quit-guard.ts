// What a quit still has to do before the main window closes: write the
// recovery copy of each image tab with unsaved changes and save the videos
// whose last edit is not on disk yet, then, while a downloaded update waits
// and this install needs no prompt, give the update flow a moment to install.
// The listener exists only while one of them can be needed (a video tab may
// have an edit at any time) or a job runs, so any other quit never passes
// through here. A close that only leaves Backstage in the tray does none of it
// and keeps the window. A real quit is only called off to ask about a running
// job (`quit-question`). Otherwise, whatever happens (an error, a slow step,
// the install not starting), the window closes once the handler returns.

import {
  type CloseRequestedEvent,
  getCurrentWindow,
} from "@tauri-apps/api/window";
import { logger } from "@/lib/logger";
import { askBeforeQuit } from "@/lib/updates/quit-question";
import { saveOpenWork } from "@/lib/updates/quit-recovery";
import { onJobsChange, runningJob } from "@/lib/updates/running-jobs";
import { dirtyProjectTabs } from "@/lib/updates/unsaved-work";
import { requestQuit } from "@/lib/updates/update-runner";
import { readyVersion, useUpdateStore } from "@/lib/updates/update-store";
import { useLiveHistoryIndexes } from "@/stores/editor-store-registry";
import { useTabsStore } from "@/stores/use-tabs-store";
import { closeQuits } from "@/studio/lib/capture-native";

let unlisten: (() => void) | null = null;
let arming: Promise<void> | null = null;
let quitting: Promise<void> | null = null;

/** An update can install on this quit, or its install already runs. */
const updateWaits = (): boolean => {
  const { phase, installInfo } = useUpdateStore.getState();
  return (
    installInfo?.silent === true &&
    (readyVersion(phase) !== null || phase.status === "installing")
  );
};

const videoIsOpen = (): boolean =>
  useTabsStore.getState().tabs.some((tab) => tab.kind === "video");

const prepareQuit = async (): Promise<void> => {
  await saveOpenWork();
  if (updateWaits()) {
    await requestQuit();
  }
};

const onClose = async (event: CloseRequestedEvent): Promise<void> => {
  const quits = await closeQuits().catch(() => true);
  if (!quits) {
    event.preventDefault();
    return;
  }
  try {
    if (quitting === null && (await askBeforeQuit())) {
      event.preventDefault();
      return;
    }
    // A second close while the first one runs waits for the same work.
    quitting ??= prepareQuit();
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
      arming = null;
      // The update or the unsaved work may have gone in the meantime.
      sync();
    })
    .catch((error: unknown) => {
      // The next change tries again.
      arming = null;
      logger.warn({ err: error }, "[Updater] Could not watch the close");
    });
};

const disarm = (): void => {
  if (arming) {
    return;
  }
  unlisten?.();
  unlisten = null;
};

/** Listens for the close exactly while a quit has something left to do. */
function sync(): void {
  if (
    updateWaits() ||
    videoIsOpen() ||
    dirtyProjectTabs().length > 0 ||
    runningJob() !== null
  ) {
    arm();
  } else {
    disarm();
  }
}

/** Follows the update and the tabs; returns the function that stops. */
export const watchQuitInstall = (): (() => void) => {
  sync();
  const stops = [
    useUpdateStore.subscribe(sync),
    useTabsStore.subscribe(sync),
    useLiveHistoryIndexes.subscribe(sync),
    onJobsChange(sync),
  ];
  return () => {
    for (const stop of stops) {
      stop();
    }
    unlisten?.();
    unlisten = null;
    quitting = null;
  };
};
