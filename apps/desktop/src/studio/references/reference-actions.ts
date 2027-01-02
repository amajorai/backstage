// What the user does with reference videos: add, stop, try again, remove.
// Reading itself is `reading-queue.ts`, a style of them `make-style.ts`.

import { logger } from "@/lib/logger";
import { nextPresetName } from "@/lib/presets/preset-collection";
import { beginJob } from "@/lib/updates/running-jobs";
import { projectNameFromPath } from "@/studio/lib/import-video";
import { removeReferenceFiles } from "@/studio/lib/native-reference";
import { linkKey } from "@/studio/references/links/parse-links";
import {
  wakeWatchQueue,
  watchQueue,
} from "@/studio/references/links/watch-queue";
import {
  readingQueue,
  STOPPED_PROBLEM,
  wakeReadingQueue,
} from "@/studio/references/reading-queue";
import { useReadingStore } from "@/studio/references/reading-store";
import {
  copyDroppedFile,
  droppedCopyPath,
  droppedFileProblem,
  stillUrl,
} from "@/studio/references/reference-files";
import {
  changeReference,
  changeReferences,
  findCollection,
  inTurn,
  useReferenceCollectionsStore,
} from "@/studio/references/references-store";
import type {
  LinkSource,
  ReferenceSource,
  VideoReference,
} from "@/studio/references/types";

export const COLLECTION_NAME_BASE = "Collection";

/** Saved while a dropped file is copied, so a cut-off copy is never read. */
export const COPY_CUT_OFF_PROBLEM =
  "The video was not copied completely. Remove it and drop it here again.";

/** A dropped file has no path, so it is known by name, size and date. */
const DROPPED_ID = "drop";
const FINGERPRINT_LENGTH = 24;

const copies = new Map<string, AbortController>();

const SEPARATORS = /\\/g;
const WINDOWS_PATH = /^(?:[a-z]:|\/\/)/i;

/** The same file gives the same key, also with other slashes or letter case. */
const pathKey = (path: string): string => {
  const key = path.replace(SEPARATORS, "/");
  return WINDOWS_PATH.test(key) ? key.toLowerCase() : key;
};

/** The same video gives the same key, whatever its path or link looks like. */
const sourceKey = (source: ReferenceSource): string =>
  source.type === "file" ? `file:${pathKey(source.path)}` : linkKey(source);

const fingerprintOf = async (file: File): Promise<string> => {
  const text = `${file.name}|${file.size}|${file.lastModified}`;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text)
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, FINGERPRINT_LENGTH);
};

const droppedPrefix = (fingerprint: string): string =>
  `${DROPPED_ID}-${fingerprint}-`;

const newReference = (
  id: string,
  source: ReferenceSource,
  title: string
): VideoReference => ({
  id,
  title,
  source,
  addedAt: new Date().toISOString(),
  status: "waiting",
});

/** The collection to add to: the given one, or a new one. */
const ensureCollection = (
  collectionId: string | null,
  name: string | undefined
): Promise<string> =>
  inTurn(async () => {
    const store = useReferenceCollectionsStore.getState();
    await store.load();
    if (collectionId !== null) {
      if (!findCollection(collectionId)) {
        throw new Error("This collection was deleted.");
      }
      return collectionId;
    }
    const { presets } = useReferenceCollectionsStore.getState();
    const created = await store.add(
      name?.trim() || nextPresetName(presets, COLLECTION_NAME_BASE),
      { references: [] }
    );
    return created.id;
  });

/** A new collection without videos. Returns its id. */
export const createCollection = (name: string): Promise<string> =>
  ensureCollection(null, name);

export interface AddReferencesResult {
  collectionId: string;
  added: VideoReference[];
  /** Files or links that were in the collection already. */
  skipped: number;
}

/** Adds what is not in the collection yet, in the given order. */
const addSources = async (args: {
  collectionId: string | null;
  collectionName?: string;
  entries: {
    source: ReferenceSource;
    title: string;
    durationMs?: number;
    problem?: string;
  }[];
}): Promise<AddReferencesResult> => {
  const collectionId = await ensureCollection(
    args.collectionId,
    args.collectionName
  );
  let added: VideoReference[] = [];
  const found = await changeReferences(collectionId, (references) => {
    const known = new Set(references.map(({ source }) => sourceKey(source)));
    added = [];
    for (const { source, title, durationMs, problem } of args.entries) {
      const key = sourceKey(source);
      if (!known.has(key)) {
        known.add(key);
        added.push({
          ...newReference(crypto.randomUUID(), source, title),
          ...(durationMs ? { durationMs } : {}),
          ...(problem ? { status: "failed", problem } : {}),
        });
      }
    }
    return [...references, ...added];
  });
  if (!found) {
    throw new Error("This collection was deleted.");
  }
  return { collectionId, added, skipped: args.entries.length - added.length };
};

/** Adds video files from disk; they are read in the background. */
export const addReferenceFiles = async ({
  files,
  ...to
}: {
  collectionId: string | null;
  collectionName?: string;
  files: { path: string; title?: string }[];
}): Promise<AddReferencesResult> => {
  const result = await addSources({
    ...to,
    entries: files.map(({ path, title }) => ({
      source: { type: "file", path },
      title: title?.trim() || projectNameFromPath(path),
    })),
  });
  wakeReadingQueue();
  return result;
};

export interface NewLink {
  link: LinkSource;
  title: string;
  durationMs?: number;
  /** Why it is not put in the line for Gemini, such as an unlisted video. */
  problem?: string;
}

/**
 * Adds links. Nothing is sent by this: a YouTube link waits until the user
 * agreed to Gemini, a link of another site until its file is added.
 */
export const addReferenceLinks = async ({
  links,
  ...to
}: {
  collectionId: string | null;
  collectionName?: string;
  links: NewLink[];
}): Promise<AddReferencesResult> => {
  const result = await addSources({
    ...to,
    entries: links.map(({ link, ...about }) => ({ ...about, source: link })),
  });
  wakeWatchQueue();
  return result;
};

/** Gives a link its video file. From then on it is a file like any other. */
export const addFileToLink = async (
  collectionId: string,
  referenceId: string,
  path: string
): Promise<void> => {
  const source: ReferenceSource = { type: "file", path };
  let twice = false;
  const found = await changeReferences(collectionId, (references) => {
    twice = references.some(
      (reference) => sourceKey(reference.source) === sourceKey(source)
    );
    return twice
      ? [...references]
      : references.map((reference) =>
          reference.id === referenceId && reference.source.type === "link"
            ? {
                // What Gemini said goes: the file is measured from scratch.
                id: reference.id,
                title: reference.title,
                addedAt: reference.addedAt,
                source,
                status: "waiting",
                // Its picture stays the same one.
                ...(reference.thumbnail
                  ? { thumbnail: reference.thumbnail }
                  : {}),
              }
            : reference
        );
  });
  if (twice) {
    throw new Error("This file is in the collection already.");
  }
  if (!found) {
    throw new Error("This collection was deleted.");
  }
  watchQueue.stop(referenceId);
  wakeReadingQueue();
};

const removeEntry = (
  collectionId: string,
  referenceId: string
): Promise<boolean> =>
  changeReferences(collectionId, (references) =>
    references.filter((reference) => reference.id !== referenceId)
  );

/** Deletes the stills and copies of references that are gone from the list. */
const removeFiles = async (referenceIds: readonly string[]): Promise<void> => {
  const results = await Promise.allSettled(
    referenceIds.map((id) => removeReferenceFiles(id))
  );
  for (const result of results) {
    if (result.status === "rejected") {
      logger.warn(
        { err: result.reason },
        "[References] Could not delete the files of a video"
      );
    }
  }
};

/** Copies one dropped file in. Returns why it failed, or null. */
const copyIn = async (
  collectionId: string,
  { id, path, file }: { id: string; path: string; file: File },
  abort: AbortController
): Promise<string | null> => {
  const { setCopying } = useReadingStore.getState();
  try {
    await copyDroppedFile({
      file,
      path,
      referenceId: id,
      onProgress: (fraction) => setCopying(id, fraction),
      signal: abort.signal,
    });
    await changeReference(
      collectionId,
      id,
      ({ problem: _copying, ...kept }) => ({ ...kept, status: "waiting" })
    );
    wakeReadingQueue();
    return null;
  } catch (error) {
    await removeEntry(collectionId, id).catch(() => undefined);
    await removeFiles([id]);
    if (abort.signal.aborted) {
      return null;
    }
    logger.error({ err: error }, "[References] Could not copy a dropped video");
    return `${file.name} could not be copied. Check that there is enough free space.`;
  } finally {
    copies.delete(id);
    setCopying(id, null);
  }
};

/**
 * Adds videos dropped on the window. A drop has no path, so each file is
 * copied into the app's folder first and the copy is deleted once read.
 * `problems` has one sentence for each file that could not be added.
 */
export const addDroppedVideos = async (args: {
  collectionId: string | null;
  files: readonly File[];
}): Promise<AddReferencesResult & { problems: string[] }> => {
  const problems: string[] = [];
  const usable: { file: File; prefix: string }[] = [];
  for (const file of args.files) {
    const problem = droppedFileProblem(file);
    if (problem) {
      problems.push(problem);
    } else {
      usable.push({ file, prefix: droppedPrefix(await fingerprintOf(file)) });
    }
  }
  if (usable.length === 0) {
    return {
      collectionId: args.collectionId ?? "",
      added: [],
      skipped: 0,
      problems,
    };
  }
  const collectionId = await ensureCollection(args.collectionId, undefined);
  const planned = await Promise.all(
    usable.map(async ({ file, prefix }) => {
      const id = `${prefix}${crypto.randomUUID().slice(0, 8)}`;
      const path = await droppedCopyPath(id, file.name);
      const reference: VideoReference = {
        ...newReference(
          id,
          { type: "file", path },
          projectNameFromPath(file.name)
        ),
        status: "failed",
        problem: COPY_CUT_OFF_PROBLEM,
      };
      return { file, path, prefix, reference };
    })
  );
  let fresh: typeof planned = [];
  const found = await changeReferences(collectionId, (references) => {
    fresh = [];
    for (const entry of planned) {
      const known = [...references, ...fresh.map((other) => other.reference)];
      if (!known.some(({ id }) => id.startsWith(entry.prefix))) {
        fresh.push(entry);
      }
    }
    // Marked before the list shows them, so none looks failed for a moment.
    for (const { reference } of fresh) {
      copies.set(reference.id, new AbortController());
      useReadingStore.getState().setCopying(reference.id, 0);
    }
    return [...references, ...fresh.map((entry) => entry.reference)];
  }).catch((error) => {
    for (const { reference } of fresh) {
      copies.delete(reference.id);
      useReadingStore.getState().setCopying(reference.id, null);
    }
    throw error;
  });
  if (!found) {
    throw new Error("This collection was deleted.");
  }
  // Quitting now would lose the files that are not copied yet.
  const endJob = beginJob("Copying reference videos");
  const added: VideoReference[] = [];
  try {
    for (const { file, path, reference } of fresh) {
      const abort = copies.get(reference.id);
      if (!abort) {
        continue;
      }
      const problem = await copyIn(
        collectionId,
        { id: reference.id, path, file },
        abort
      );
      if (problem) {
        problems.push(problem);
      } else if (!abort.signal.aborted) {
        added.push(reference);
      }
    }
  } finally {
    endJob();
  }
  return {
    collectionId,
    added,
    skipped: usable.length - fresh.length,
    problems,
  };
};

/** Ends what is being done for a video, whichever line it is in. */
const stopReading = async (referenceId: string): Promise<void> => {
  watchQueue.stop(referenceId);
  await readingQueue.stop(referenceId);
};

/** Stops a video that is copied, waits or is being read. */
export const stopReference = async (
  collectionId: string,
  referenceId: string
): Promise<void> => {
  const copy = copies.get(referenceId);
  if (copy) {
    copy.abort();
    return;
  }
  await changeReference(collectionId, referenceId, (reference) =>
    reference.status === "waiting"
      ? { ...reference, status: "failed", problem: STOPPED_PROBLEM }
      : reference
  );
  await stopReading(referenceId);
};

/** A link nobody but the user can watch: it only waits for its file. */
export const needsFile = ({ source }: VideoReference): boolean =>
  source.type === "link" && source.videoId === undefined;

/** True when reading the video again can work. */
export const canRetry = (reference: VideoReference): boolean =>
  reference.status === "failed" &&
  reference.problem !== COPY_CUT_OFF_PROBLEM &&
  !needsFile(reference);

/** Puts a failed or stopped video back in the line. */
export const retryReference = async (
  collectionId: string,
  referenceId: string
): Promise<void> => {
  await changeReference(collectionId, referenceId, (reference) => {
    if (!canRetry(reference)) {
      return reference;
    }
    const { problem: _old, ...kept } = reference;
    return { ...kept, status: "waiting" };
  });
  wakeReadingQueue();
  wakeWatchQueue();
};

/** Takes a video out of the collection and deletes its stills. */
export const removeReference = async (
  collectionId: string,
  referenceId: string
): Promise<void> => {
  copies.get(referenceId)?.abort();
  await removeEntry(collectionId, referenceId);
  // Also ends the ffmpeg job; `stop` ends the part after it.
  await stopReading(referenceId).catch(() => undefined);
  await removeFiles([referenceId]);
};

export const renameCollection = (
  collectionId: string,
  name: string
): Promise<void> =>
  inTurn(() =>
    useReferenceCollectionsStore.getState().rename(collectionId, name)
  );

/** Deletes a collection with its stills. Styles made from it stay. */
export const deleteCollection = async (collectionId: string): Promise<void> => {
  const removed = await inTurn(() =>
    useReferenceCollectionsStore.getState().remove(collectionId)
  );
  const ids = removed?.value.references.map(({ id }) => id) ?? [];
  for (const id of ids) {
    copies.get(id)?.abort();
    await stopReading(id).catch(() => undefined);
  }
  await removeFiles(ids);
};

/** The address of a still, for an `<img>`. */
export const frameUrl = (referenceId: string, name: string): Promise<string> =>
  stillUrl(referenceId, name);
