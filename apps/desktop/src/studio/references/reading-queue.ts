// Reads reference videos in the background, one at a time, oldest first:
// ffmpeg measures the file, `measureReference` turns that into findings, and
// only the stills the findings point to are kept. It starts with the app.
// What is left to read is the status saved with each reference, so closing
// the app loses nothing, and one video that fails does not stop the rest.
// Links have a line of their own (`links/watch-queue.ts`), so a file never
// waits for the internet.

import { logger } from "@/lib/logger";
import {
  ensureVideoTools,
  VideoToolsMissingError,
} from "@/studio/lib/import-video";
import {
  cancelReferenceJob,
  keepReferenceFrames,
  measureReferenceFile,
  onReferenceProgress,
  type RawReference,
} from "@/studio/lib/native-reference";
import { useReadingStore } from "@/studio/references/reading-store";
import {
  deleteDroppedCopy,
  loadStill,
} from "@/studio/references/reference-files";
import {
  changeReference,
  useReferenceCollectionsStore,
} from "@/studio/references/references-store";
import type {
  Moment,
  ReferenceMeasurement,
  VideoReference,
} from "@/studio/references/types";
import { useStudioUiStore } from "@/studio/stores/studio-ui-store";

/** ffmpeg's part of the progress bar; finding words takes the rest. */
const FFMPEG_SHARE = 0.4;
/** The still that stands for the video is taken this far in. */
const POSTER_PLACE = 0.25;

export const STOPPED_PROBLEM = "Reading was stopped.";
const UNKNOWN_PROBLEM = "Something went wrong while reading this video.";

export interface ReadingDeps {
  /** Throws `VideoToolsMissingError` when ffmpeg is not set up. */
  ensureTools: () => Promise<void>;
  measureFile: typeof measureReferenceFile;
  cancelJob: typeof cancelReferenceJob;
  keepFrames: typeof keepReferenceFrames;
  /** Turns the raw numbers and stills of one video into findings. */
  findings: (
    raw: RawReference,
    referenceId: string,
    onProgress: (fraction: number) => void,
    signal: AbortSignal
  ) => Promise<ReferenceMeasurement>;
  deleteCopy: (reference: VideoReference) => Promise<void>;
}

const momentsOf = (measurement: ReferenceMeasurement): Moment[] => [
  ...(measurement.pace?.moments ?? []),
  ...(measurement.captions?.moments ?? []),
  ...measurement.titles.flatMap((title) => title.moments),
  ...(measurement.layout?.moments ?? []),
  ...(measurement.colour?.moments ?? []),
  ...(measurement.sound?.moments ?? []),
  ...(measurement.zooms?.moments ?? []),
];

/** The still shown in the list: about a quarter in, past most intros. */
export const posterOf = (raw: RawReference): string | undefined => {
  const wanted = raw.durationMs * POSTER_PLACE;
  let best: { name: string; away: number } | undefined;
  for (const frame of raw.frames) {
    const away = Math.abs(frame.atMs - wanted);
    if (!best || away < best.away) {
      best = { name: frame.name, away };
    }
  }
  return best?.name;
};

/** Every still to keep, once: a still can be in the list twice. */
export const framesToKeep = (
  measurement: ReferenceMeasurement,
  poster: string | undefined
): string[] => {
  const names = new Set<string>(poster ? [poster] : []);
  for (const { frame } of momentsOf(measurement)) {
    if (frame) {
      names.add(frame);
    }
  }
  return [...names];
};

/**
 * Rust answers with a sentence for the user, and so does a plain `Error` of
 * the measuring; a `TypeError` and the like is our own fault.
 */
export const readingProblemOf = (error: unknown): string => {
  if (typeof error === "string" && error) {
    return error;
  }
  return error instanceof Error && error.name === "Error" && error.message
    ? error.message
    : UNKNOWN_PROBLEM;
};

/** A waiting video, with what its line needs to read it. */
export interface QueueEntry<T> {
  collectionId: string;
  reference: VideoReference;
  work: T;
}

/** The oldest waiting video `workOf` gives work for, in every collection. */
export const nextWaiting = <T>(
  skipped: ReadonlySet<string>,
  workOf: (reference: VideoReference) => T | null
): QueueEntry<T> | null => {
  let next: QueueEntry<T> | null = null;
  for (const collection of useReferenceCollectionsStore.getState().presets) {
    for (const reference of collection.value.references) {
      const work =
        reference.status === "waiting" && !skipped.has(reference.id)
          ? workOf(reference)
          : null;
      if (
        work !== null &&
        (next === null || reference.addedAt < next.reference.addedAt)
      ) {
        next = { collectionId: collection.id, reference, work };
      }
    }
  }
  return next;
};

const filePathOf = ({ source }: VideoReference): string | null =>
  source.type === "file" ? source.path : null;

const setProgress = (referenceId: string, fraction: number): void => {
  const { reading } = useReadingStore.getState();
  // The fraction never goes back, and a late event of a past video is ignored.
  if (reading?.referenceId === referenceId && fraction > reading.fraction) {
    useReadingStore.setState({
      reading: { referenceId, fraction: Math.min(1, fraction) },
    });
  }
};

export const createReadingQueue = (deps: ReadingDeps) => {
  let active = false;
  let current: {
    referenceId: string;
    jobId: string;
    abort: AbortController;
  } | null = null;

  const measure = async (
    { reference, work: path }: QueueEntry<string>,
    jobId: string,
    signal: AbortSignal
  ) => {
    const raw = await deps.measureFile({
      jobId,
      referenceId: reference.id,
      path,
    });
    signal.throwIfAborted();
    setProgress(reference.id, FFMPEG_SHARE);
    const measurement = await deps.findings(
      raw,
      reference.id,
      (fraction) =>
        setProgress(reference.id, FFMPEG_SHARE + fraction * (1 - FFMPEG_SHARE)),
      signal
    );
    signal.throwIfAborted();
    const poster = posterOf(raw);
    try {
      await deps.keepFrames({
        referenceId: reference.id,
        keep: framesToKeep(measurement, poster),
      });
    } catch (error) {
      // Only disk space: the stills the findings need are all there.
      logger.warn({ err: error }, "[References] Could not delete extra stills");
    }
    signal.throwIfAborted();
    return { measurement, poster, durationMs: raw.durationMs };
  };

  const readOne = async (entry: QueueEntry<string>): Promise<void> => {
    const { collectionId, reference } = entry;
    const { id } = reference;
    const abort = new AbortController();
    const jobId = crypto.randomUUID();
    current = { referenceId: id, jobId, abort };
    useReadingStore.setState({ reading: { referenceId: id, fraction: 0 } });
    try {
      const started = await changeReference(
        collectionId,
        id,
        ({ problem: _old, ...kept }) => ({ ...kept, status: "reading" })
      );
      if (!started) {
        return;
      }
      abort.signal.throwIfAborted();
      const { measurement, poster, durationMs } = await measure(
        entry,
        jobId,
        abort.signal
      );
      const saved = await changeReference(collectionId, id, (latest) => ({
        ...latest,
        status: "ready",
        measurement,
        durationMs,
        ...(poster ? { poster } : {}),
      }));
      if (saved) {
        await deps.deleteCopy(saved);
      }
    } catch (error) {
      const stopped = abort.signal.aborted;
      if (!stopped) {
        logger.error(
          { err: error, referenceId: id },
          "[References] Could not read a video"
        );
      }
      await changeReference(collectionId, id, (latest) => ({
        ...latest,
        status: "failed",
        problem: stopped ? STOPPED_PROBLEM : readingProblemOf(error),
      }));
    } finally {
      current = null;
      useReadingStore.setState({ reading: null });
    }
  };

  /** True when ffmpeg is there; otherwise the videos wait. */
  const toolsReady = async (): Promise<boolean> => {
    try {
      await deps.ensureTools();
      useReadingStore.setState({ toolsMissing: false });
      return true;
    } catch (error) {
      if (error instanceof VideoToolsMissingError) {
        useReadingStore.setState({ toolsMissing: true });
      } else {
        logger.error({ err: error }, "[References] Could not check ffmpeg");
      }
      return false;
    }
  };

  /** Reads everything that waits. Fine to call at any time, also twice. */
  const wake = async (): Promise<void> => {
    if (active) {
      return;
    }
    active = true;
    // A reference whose status cannot be saved is left for the next start.
    const skipped = new Set<string>();
    try {
      await useReferenceCollectionsStore.getState().load();
      if (useReferenceCollectionsStore.getState().lock) {
        return;
      }
      let next = nextWaiting(skipped, filePathOf);
      while (next && (await toolsReady())) {
        try {
          await readOne(next);
        } catch (error) {
          logger.error({ err: error }, "[References] Could not save a status");
          skipped.add(next.reference.id);
        }
        next = nextWaiting(skipped, filePathOf);
      }
      if (!next) {
        useReadingStore.setState({ toolsMissing: false });
      }
    } finally {
      active = false;
    }
  };

  /** Stops the video if it is the one being read; it ends as stopped. */
  const stop = async (referenceId: string): Promise<void> => {
    if (current?.referenceId !== referenceId) {
      return;
    }
    const { jobId, abort } = current;
    abort.abort();
    await deps.cancelJob(jobId);
  };

  const onFfmpegProgress = (jobId: string, fraction: number): void => {
    if (current?.jobId === jobId) {
      setProgress(current.referenceId, fraction * FFMPEG_SHARE);
    }
  };

  return { wake, stop, onFfmpegProgress };
};

const liveDeps: ReadingDeps = {
  ensureTools: ensureVideoTools,
  measureFile: measureReferenceFile,
  cancelJob: cancelReferenceJob,
  keepFrames: keepReferenceFrames,
  // Loaded with the first video: most starts have nothing to read.
  findings: async (raw, referenceId, onProgress, signal) => {
    const [{ measureReference }, { findText }] = await Promise.all([
      import("@/studio/references/measure"),
      import("@/studio/references/text-finder"),
    ]);
    return measureReference(raw, {
      loadFrame: (name) => loadStill(referenceId, name),
      findText,
      onProgress,
      signal,
    });
  },
  deleteCopy: deleteDroppedCopy,
};

export const readingQueue = createReadingQueue(liveDeps);

export const wakeReadingQueue = (): void => {
  readingQueue.wake().catch((error) => {
    logger.error({ err: error }, "[References] The reading queue stopped");
  });
};

let started = false;

/** Starts reading what an earlier run left. Called once, when the app starts. */
export const startReadingQueue = (): void => {
  if (started) {
    return;
  }
  started = true;
  onReferenceProgress(({ jobId, fraction }) =>
    readingQueue.onFfmpegProgress(jobId, fraction)
  )
    // Outside Tauri (tests, browser preview) there is no event bus.
    .catch(() => undefined);
  // The record dialog sets up ffmpeg: look again when it closes.
  useStudioUiStore.subscribe((state, previous) => {
    if (previous.recorderOpen && !state.recorderOpen) {
      wakeReadingQueue();
    }
  });
  wakeReadingQueue();
};
