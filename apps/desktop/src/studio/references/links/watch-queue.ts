// Lets Gemini watch the YouTube links in the collections, one at a time,
// oldest first. It starts with the app. What is left is the status saved
// with each reference, so closing the app loses nothing. A video Gemini
// cannot watch fails alone; when nothing can be watched (no key, a limit,
// no internet) the links wait, and the page says why.

import { logger } from "@/lib/logger";
import { useAiSettingsStore } from "@/stores/use-ai-settings-store";
import {
  mayWatchLinks,
  useWatchConsentStore,
} from "@/studio/references/links/watch-consent";
import {
  hasGeminiKey,
  WatchLaterError,
  watchVideo,
} from "@/studio/references/links/watch-video";
import {
  nextWaiting,
  type QueueEntry,
  readingProblemOf,
  STOPPED_PROBLEM,
} from "@/studio/references/reading-queue";
import {
  type LinksPause,
  useReadingStore,
} from "@/studio/references/reading-store";
import {
  changeReference,
  useReferenceCollectionsStore,
} from "@/studio/references/references-store";
import type { VideoReference } from "@/studio/references/types";

const MINUTE_MS = 60_000;
/** Without a time from Google: soon at first, then less and less often. */
const WAITS_MS = [1, 5, 15, 60].map((minutes) => minutes * MINUTE_MS);
/** A video Google keeps failing on must not hold up the others. */
const MAX_BUSY_TRIES = 3;
const BUSY_PROBLEM =
  "Google could not answer for this video. Try again later, or add the file.";

export interface WatchQueueDeps {
  mayWatch: () => boolean;
  hasKey: () => Promise<boolean>;
  watch: typeof watchVideo;
  now: () => number;
  /** Runs something later; gives back how to call it off. */
  later: (run: () => void, waitMs: number) => () => void;
}

const videoIdOf = ({ source }: VideoReference): string | null =>
  source.type === "link" ? (source.videoId ?? null) : null;

const setPause = (linksPaused: LinksPause | null): void =>
  useReadingStore.setState({ linksPaused });

interface WatchJob {
  referenceId: string;
  abort: AbortController;
  /** The user stopped this video; otherwise it goes back in the line. */
  byUser: boolean;
}

export const createWatchQueue = (deps: WatchQueueDeps) => {
  let active = false;
  /** Something changed while the line was busy: look once more. */
  let again = false;
  let callOff: (() => void) | null = null;
  /** Pauses in a row, for how long the next one is. */
  let misses = 0;
  const busyTries = new Map<string, number>();
  let current: WatchJob | null = null;

  const pauseFor = ({ reason, waitMs }: WatchLaterError): void => {
    if (reason === "choice") {
      return;
    }
    if (reason === "key") {
      setPause({ reason, until: null });
      return;
    }
    const wait =
      waitMs ?? WAITS_MS[Math.min(misses, WAITS_MS.length - 1)] ?? MINUTE_MS;
    misses += 1;
    setPause({ reason, until: deps.now() + wait });
    callOff?.();
    callOff = deps.later(tryNow, wait);
  };

  const triedTooOften = (id: string, error: WatchLaterError): boolean => {
    if (error.reason !== "busy") {
      return false;
    }
    const tries = (busyTries.get(id) ?? 0) + 1;
    busyTries.set(id, tries);
    return tries >= MAX_BUSY_TRIES;
  };

  /** Why a video failed, or null when it goes back in the line. */
  const problemOf = (
    error: unknown,
    { referenceId, abort, byUser }: WatchJob
  ): string | null => {
    if (abort.signal.aborted) {
      return byUser ? STOPPED_PROBLEM : null;
    }
    if (error instanceof WatchLaterError) {
      logger.warn(
        { reason: error.reason },
        "[References] Gemini cannot watch links right now"
      );
      pauseFor(error);
      return triedTooOften(referenceId, error) ? BUSY_PROBLEM : null;
    }
    logger.warn(
      { err: error, referenceId },
      "[References] Gemini could not watch a video"
    );
    return readingProblemOf(error);
  };

  const watchOne = async ({
    collectionId,
    reference,
    work: videoId,
  }: QueueEntry<string>): Promise<void> => {
    const { id, durationMs } = reference;
    const abort = new AbortController();
    const job: WatchJob = { referenceId: id, abort, byUser: false };
    current = job;
    /** Saves, unless the link became a file or is gone by now. */
    const change = (next: (latest: VideoReference) => VideoReference) =>
      changeReference(collectionId, id, (latest) =>
        videoIdOf(latest) === videoId ? next(latest) : latest
      );
    useReadingStore.setState({ watching: id });
    try {
      const started = await change(({ problem: _old, ...kept }) => ({
        ...kept,
        status: "reading",
      }));
      if (!started || videoIdOf(started) !== videoId) {
        return;
      }
      abort.signal.throwIfAborted();
      const measurement = await deps.watch(
        { videoId, ...(durationMs ? { durationMs } : {}) },
        abort.signal
      );
      abort.signal.throwIfAborted();
      misses = 0;
      busyTries.delete(id);
      await change((latest) => ({
        ...latest,
        status: "ready",
        measurement,
        durationMs: latest.durationMs ?? measurement.durationMs,
      }));
    } catch (error) {
      const problem = problemOf(error, job);
      if (problem === null) {
        await change((latest) => ({ ...latest, status: "waiting" }));
        return;
      }
      busyTries.delete(id);
      await change((latest) => ({ ...latest, status: "failed", problem }));
    } finally {
      current = null;
      useReadingStore.setState({ watching: null });
    }
  };

  /** True when a link can be watched now; sets why not for the page. */
  const mayGoOn = async (): Promise<boolean> => {
    const pause = useReadingStore.getState().linksPaused;
    const paused =
      pause !== null && (pause.until === null || pause.until > deps.now());
    if (paused || !deps.mayWatch()) {
      return false;
    }
    if (await deps.hasKey()) {
      setPause(null);
      return true;
    }
    setPause({ reason: "key", until: null });
    return false;
  };

  const goThrough = async (): Promise<void> => {
    // A reference whose status cannot be saved is left for the next start.
    const skipped = new Set<string>();
    await useReferenceCollectionsStore.getState().load();
    if (useReferenceCollectionsStore.getState().lock) {
      return;
    }
    let next = nextWaiting(skipped, videoIdOf);
    while (next && (await mayGoOn())) {
      try {
        await watchOne(next);
      } catch (error) {
        logger.error({ err: error }, "[References] Could not save a status");
        skipped.add(next.reference.id);
      }
      next = nextWaiting(skipped, videoIdOf);
    }
  };

  /** Watches everything that waits. Fine to call at any time, also twice. */
  const wake = async (): Promise<void> => {
    if (active) {
      again = true;
      return;
    }
    active = true;
    try {
      do {
        again = false;
        await goThrough();
      } while (again);
    } finally {
      active = false;
    }
  };

  const wakeAlone = (): void => {
    wake().catch((error) => {
      logger.error({ err: error }, "[References] The line of links stopped");
    });
  };

  /** Ends a pause: its time is over, or the user changed something. */
  function tryNow(): void {
    callOff?.();
    callOff = null;
    setPause(null);
    wakeAlone();
  }

  /** Stops the video if it is the one being watched; it ends as stopped. */
  const stop = (referenceId: string): void => {
    if (current?.referenceId === referenceId) {
      current.byUser = true;
      current.abort.abort();
    }
  };

  /** Stops sending at once; the video goes back in the line. */
  const takeBack = (): void => {
    current?.abort.abort();
  };

  return { wake, tryNow, stop, takeBack };
};

export const watchQueue = createWatchQueue({
  mayWatch: mayWatchLinks,
  hasKey: hasGeminiKey,
  watch: watchVideo,
  now: () => Date.now(),
  later: (run, waitMs) => {
    const timer = setTimeout(run, waitMs);
    return () => clearTimeout(timer);
  },
});

export const wakeWatchQueue = (): void => {
  watchQueue.wake().catch((error) => {
    logger.error({ err: error }, "[References] The line of links stopped");
  });
};

let started = false;

/** Goes on with the links of an earlier run. Called once, when the app starts. */
export const startWatchQueue = (): void => {
  if (started) {
    return;
  }
  started = true;
  useWatchConsentStore.subscribe(({ choice }, previous) => {
    if (choice === previous.choice) {
      return;
    }
    if (choice === "agreed") {
      watchQueue.tryNow();
    } else {
      watchQueue.takeBack();
    }
  });
  // A key was added, changed or removed: what was refused may work now.
  useAiSettingsStore.subscribe(({ keyed }, previous) => {
    if (
      keyed !== previous.keyed &&
      useReadingStore.getState().linksPaused?.reason === "key"
    ) {
      watchQueue.tryNow();
    }
  });
  window.addEventListener("online", () => {
    if (useReadingStore.getState().linksPaused?.reason === "offline") {
      watchQueue.tryNow();
    }
  });
  wakeWatchQueue();
};
