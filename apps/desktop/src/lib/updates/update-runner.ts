// Runs the update machine: sends it events, keeps its state in the update
// store and carries out the effects it returns (download, prompt, retry
// timers, install, relaunch). The rules live in `update-machine.ts`; this
// file only talks to Tauri, the clock and the toasts.

import { invoke } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import type { Update } from "@tauri-apps/plugin-updater";
import { logger } from "@/lib/logger";
import { flushBeforeInstall } from "@/lib/updates/before-install";
import { hasUnsavedWork } from "@/lib/updates/unsaved-work";
import {
  type InstallReason,
  step,
  type UpdateEffect,
  type UpdateEvent,
} from "@/lib/updates/update-machine";
import { notify } from "@/lib/updates/update-notices";
import { useUpdateStore } from "@/lib/updates/update-store";
import { windowShown } from "@/lib/updates/window-shown";

/** How long the prompt stays; letting it go counts as "later". */
export const PROMPT_MS = 20_000;
/** At most this long for the steps before an install on quit. */
export const QUIT_PREPARE_MS = 3000;
/**
 * At most this long for the saves before a restart the user asked for. A
 * stuck save then fails the install, which brings back the Restart button,
 * instead of leaving "Restarting" on screen for good.
 */
export const RESTART_PREPARE_MS = 30_000;

let retryTimer: ReturnType<typeof setTimeout> | null = null;
let promptTimer: ReturnType<typeof setTimeout> | null = null;
let runCheck: (manual: boolean) => Promise<void> = async () => undefined;
const quitWaiters: Array<() => void> = [];

/** The check that retries and the Retry button start (set by the hook). */
export const setUpdateCheck = (
  check: (manual: boolean) => Promise<void>
): void => {
  runCheck = check;
};

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Sends one event to the machine and runs what it asks for. */
export const dispatch = (event: UpdateEvent): void => {
  const { state, effects } = step(useUpdateStore.getState().phase, event);
  useUpdateStore.setState({ phase: state });
  for (const effect of effects) {
    runEffect(effect);
  }
};

/** The update the last check found; null clears it. */
export const setPendingUpdate = (update: Update | null): void => {
  useUpdateStore.setState({ available: update });
};

const download = async (update: Update): Promise<void> => {
  let total = 0;
  let received = 0;
  try {
    await update.download((event) => {
      if (event.event === "Started") {
        total = event.data.contentLength ?? 0;
      } else if (event.event === "Progress") {
        received += event.data.chunkLength;
        if (total > 0) {
          dispatch({
            type: "downloadProgress",
            progress: (received / total) * 100,
          });
        }
      }
    });
    // `download` resolves only after the minisign check of the bytes.
    dispatch({ type: "downloadDone" });
  } catch (error) {
    logger.warn({ err: error }, "[Updater] Download failed");
    dispatch({
      type: "downloadFailed",
      reason: errorText(error),
      now: Date.now(),
    });
  }
};

const withTimeout = <T>(work: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out")), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });

const prepareInstall = async (version: string, reason: InstallReason) => {
  await flushBeforeInstall();
  if (reason === "quit") {
    // The quiet installer starts the app again; this tells that start to
    // exit at once (Rust, Windows only; a no-op elsewhere).
    await invoke("mark_update_quit", { version });
  }
};

/**
 * Replaces the app. Rust ends a close that is held for too long; while it
 * knows of the install it waits, so a slow disk never gets half an app.
 */
const replaceApp = async (update: Update): Promise<void> => {
  const tellRust = (installing: boolean) =>
    invoke("set_update_installing", { installing }).catch((error: unknown) => {
      logger.warn({ err: error }, "[Updater] Install state not passed on");
    });
  await tellRust(true);
  try {
    // Windows: the process exits in here and the installer takes over.
    await update.install();
  } finally {
    await tellRust(false);
  }
};

const install = async (version: string, reason: InstallReason) => {
  const update = useUpdateStore.getState().available;
  try {
    if (!update) {
      throw new Error("No downloaded update");
    }
    // On quit nothing may hold the app open: slow or failing preparation
    // means no install, the app just closes. On a restart it means the
    // install fails and can be tried again.
    await withTimeout(
      prepareInstall(version, reason),
      reason === "quit" ? QUIT_PREPARE_MS : RESTART_PREPARE_MS
    );
    await replaceApp(update);
    dispatch({ type: "installDone" });
  } catch (error) {
    logger.warn({ err: error, reason }, "[Updater] Install failed");
    dispatch({ type: "installFailed", reason: errorText(error) });
  }
};

const clearPromptTimer = () => {
  if (promptTimer) {
    clearTimeout(promptTimer);
    promptTimer = null;
  }
};

/** The prompt that a download is ready; without an answer it is "later". */
const showPrompt = (version: string): void => {
  const { phase } = useUpdateStore.getState();
  if (phase.status !== "ready" || phase.version !== version) {
    return; // Answered in the meantime.
  }
  clearPromptTimer();
  notify.ready(version, PROMPT_MS, restartToUpdate);
  promptTimer = setTimeout(() => {
    promptTimer = null;
    dispatch({ type: "userLater" });
  }, PROMPT_MS);
};

/** In the tray nobody sees the prompt, and it would run out unanswered. */
const promptWhenSeen = async (version: string): Promise<void> => {
  try {
    await windowShown();
  } catch (error) {
    logger.warn({ err: error }, "[Updater] Window state unknown");
  }
  showPrompt(version);
};

/** Restart to update, from the prompt, Settings or the command palette. */
export const restartToUpdate = (): void => {
  clearPromptTimer();
  notify.dismissReady();
  dispatch({ type: "userRestart" });
};

/** The unsaved-work dialog's answer. */
export const answerUnsaved = (saved: boolean | "later"): void => {
  useUpdateStore.setState({ unsavedPrompt: null });
  dispatch(
    saved === "later" ? { type: "userLater" } : { type: "workSaved", ok: saved }
  );
};

/**
 * The user closes the app. Resolves when the app may close: at once, or
 * after an install on the way out (which on Windows never returns).
 */
export const requestQuit = (): Promise<void> =>
  new Promise<void>((resolve) => {
    quitWaiters.push(resolve);
    const silent = useUpdateStore.getState().installInfo?.silent ?? false;
    let unsaved = true;
    try {
      unsaved = hasUnsavedWork();
    } catch (error) {
      logger.warn({ err: error }, "[Updater] Unsaved check failed at quit");
    }
    dispatch({ type: "quitRequested", silent, unsaved });
  });

function runEffect(effect: UpdateEffect): void {
  switch (effect.type) {
    case "check":
      runCheck(false).catch(() => undefined);
      return;
    case "startDownload": {
      const update = useUpdateStore.getState().available;
      if (update) {
        download(update).catch(() => undefined);
      }
      return;
    }
    case "showPrompt":
      promptWhenSeen(effect.version).catch(() => undefined);
      return;
    case "scheduleRetry":
      if (retryTimer) {
        clearTimeout(retryTimer);
      }
      retryTimer = setTimeout(
        () => {
          retryTimer = null;
          dispatch({ type: "retryDue" });
        },
        Math.max(0, effect.at - Date.now())
      );
      return;
    case "cancelRetry":
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      return;
    case "checkUnsaved":
      dispatch(
        hasUnsavedWork()
          ? { type: "unsavedFound" }
          : { type: "workSaved", ok: true }
      );
      return;
    case "askUnsaved":
      useUpdateStore.setState({ unsavedPrompt: effect.version });
      return;
    case "install":
      install(effect.version, effect.reason).catch(() => undefined);
      return;
    case "relaunch":
      relaunch().catch((error: unknown) => {
        logger.warn({ err: error }, "[Updater] Relaunch failed");
      });
      return;
    case "quit":
      for (const resolve of quitWaiters.splice(0)) {
        resolve();
      }
      return;
    case "answer":
      notify.answer(effect.answer, {
        restart: restartToUpdate,
        retry: () => {
          runCheck(true).catch(() => undefined);
        },
      });
      return;
    case "notifySaveFailed":
      notify.saveFailed();
      return;
    case "notifyInstallFailed":
      notify.installFailed(restartToUpdate);
      return;
    default:
      return;
  }
}

/** Drops timers and the machine state (tests, and a license change). */
export const resetUpdateRunner = (): void => {
  clearPromptTimer();
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  quitWaiters.splice(0);
};
