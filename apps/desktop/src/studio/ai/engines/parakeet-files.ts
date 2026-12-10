// Parakeet's model files on the main thread: downloaded by Rust into the
// app's model cache (`hf-download.ts`), checked there against the pinned size
// and SHA-256, then read back for the worker. The worker cannot call Rust, so
// it gets the files from here (`parakeet-client.ts`).

import {
  type HfClient,
  hfCacheDelete,
  hfCached,
  hfDownload,
  hfReadBlob,
  isHfCancelled,
} from "@/lib/hf-download";
import {
  PARAKEET_FILE_INFO,
  PARAKEET_LEGACY_CACHE_PREFIX,
  PARAKEET_REPO,
  type ParakeetBackend,
  type ParakeetFileInfo,
  parakeetFileNames,
  parakeetFileUrl,
  pickParakeetBackend,
} from "@/studio/ai/engines/parakeet";
import { CancelledError } from "@/studio/ai/engines/types";

/** The model cache calls Parakeet makes, replaceable in tests. */
export type ParakeetCache = Pick<
  HfClient,
  "download" | "cached" | "readBlob" | "cacheDelete"
>;

const modelCache: ParakeetCache = {
  download: hfDownload,
  cached: hfCached,
  readBlob: hfReadBlob,
  cacheDelete: hfCacheDelete,
};

export interface ParakeetFilesOptions {
  /** Share of the bytes of every file that are on this PC, 0 to 1. */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

const infoOf = (name: string): ParakeetFileInfo => {
  const info = PARAKEET_FILE_INFO[name];
  if (!info) {
    throw new Error(`The model file ${name} is not part of the pinned model`);
  }
  return info;
};

const throwIfAborted = (signal?: AbortSignal): void => {
  if (signal?.aborted) {
    throw new CancelledError();
  }
};

/**
 * Deletes the copies of the model that versions before 2.0.11 kept in the
 * browser's Cache API (about 1.2 GB). Nothing reads them any more.
 */
const deleteLegacyCopies = async (): Promise<void> => {
  if (typeof caches === "undefined") {
    return;
  }
  for (const name of await caches.keys()) {
    if (name.startsWith(PARAKEET_LEGACY_CACHE_PREFIX)) {
      await caches.delete(name);
    }
  }
};

/**
 * Downloads every file of `backend` that is not cached yet (one after the
 * other: the encoder alone is over 600 MB), then reads them all back. Once
 * every file is in the model cache, the copies an older version kept are
 * deleted; a failure there leaves them and still loads the model. A cancel
 * throws `CancelledError`.
 */
export const fetchParakeetFiles = async (
  backend: ParakeetBackend,
  { onProgress, signal }: ParakeetFilesOptions = {},
  cache: ParakeetCache = modelCache
): Promise<Record<string, Blob>> => {
  const names = parakeetFileNames(backend);
  const total = names.reduce((sum, name) => sum + infoOf(name).bytes, 0);
  let done = 0;
  try {
    for (const name of names) {
      const info = infoOf(name);
      await cache.download({
        url: parakeetFileUrl(name),
        expected: info,
        signal,
        onProgress: ({ received }) =>
          onProgress?.(Math.min(1, (done + received) / total)),
      });
      done += info.bytes;
    }
    await deleteLegacyCopies().catch(() => undefined);
    const blobs: Record<string, Blob> = {};
    for (const name of names) {
      throwIfAborted(signal);
      blobs[name] = await cache.readBlob(
        parakeetFileUrl(name),
        infoOf(name).bytes
      );
    }
    throwIfAborted(signal);
    return blobs;
  } catch (error) {
    throw isHfCancelled(error) ? new CancelledError() : error;
  }
};

/** True when every file of this machine's backend is in the model cache. */
export const isParakeetCached = async (
  cache: ParakeetCache = modelCache
): Promise<boolean> => {
  const names = parakeetFileNames(await pickParakeetBackend());
  for (const name of names) {
    if (!(await cache.cached(parakeetFileUrl(name), infoOf(name).bytes))) {
      return false;
    }
  }
  return true;
};

/** Deletes every cached Parakeet file, with the copies older versions kept. */
export const deleteParakeetCache = async (
  cache: ParakeetCache = modelCache
): Promise<void> => {
  await cache.cacheDelete(PARAKEET_REPO);
  await deleteLegacyCopies();
};
