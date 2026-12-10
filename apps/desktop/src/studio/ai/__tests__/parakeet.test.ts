import { afterEach, describe, expect, test } from "bun:test";
import { type HfDownloadOptions, HfError } from "@/lib/hf-download";
import {
  overrideParakeetBackend,
  PARAKEET_BASE_URL,
  PARAKEET_FILE_INFO,
  PARAKEET_FILES,
  PARAKEET_LEGACY_CACHE_PREFIX,
  PARAKEET_REPO,
  PARAKEET_REVISION,
  parakeetFileNames,
  parakeetFileUrl,
} from "@/studio/ai/engines/parakeet";
import {
  deleteParakeetCache,
  fetchParakeetFiles,
  isParakeetCached,
  type ParakeetCache,
} from "@/studio/ai/engines/parakeet-files";
import { CancelledError } from "@/studio/ai/engines/types";

const COMMIT_ID = /^[0-9a-f]{40}$/;
const SHA256 = /^[0-9a-f]{64}$/;

describe("Parakeet model pin", () => {
  test("the revision is a full commit id, never a branch or tag", () => {
    expect(PARAKEET_REVISION).toMatch(COMMIT_ID);
  });

  test("every download URL carries the pinned revision on Hugging Face", () => {
    expect(PARAKEET_BASE_URL).toBe(
      `https://huggingface.co/${PARAKEET_REPO}/resolve/${PARAKEET_REVISION}/`
    );
    expect(PARAKEET_BASE_URL).not.toContain("/main/");
  });

  test("every file URL is the pinned base and the file name", () => {
    for (const name of parakeetFileNames("wasm")) {
      expect(parakeetFileUrl(name)).toBe(`${PARAKEET_BASE_URL}${name}`);
    }
  });

  test("every file of every backend has a pinned size and hash", () => {
    for (const files of Object.values(PARAKEET_FILES)) {
      for (const name of Object.values(files)) {
        const info = PARAKEET_FILE_INFO[name];
        expect(info).toBeDefined();
        expect(info.bytes).toBeGreaterThan(0);
        expect(info.sha256).toMatch(SHA256);
      }
    }
  });
});

/** A model cache in memory that records what Parakeet asks of it. */
const fakeCache = (cachedNames: string[] = []) => {
  const downloads: HfDownloadOptions[] = [];
  const reads: [string, number][] = [];
  const deleted: string[] = [];
  const cached = new Set(cachedNames.map(parakeetFileUrl));
  const cache: ParakeetCache = {
    download: (options) => {
      downloads.push(options);
      const size = options.expected.bytes;
      options.onProgress?.({ received: size / 2, total: size });
      options.onProgress?.({ received: size, total: size });
      cached.add(options.url);
      return Promise.resolve(size);
    },
    cached: (url, bytes) =>
      Promise.resolve(cached.has(url) && bytes !== undefined),
    readBlob: (url, size) => {
      reads.push([url, size]);
      return Promise.resolve(new Blob([url]));
    },
    cacheDelete: (repo) => {
      deleted.push(repo);
      return Promise.resolve();
    },
  };
  return { cache, downloads, reads, deleted };
};

const WASM_FILES = parakeetFileNames("wasm");

/** The name 2.0.10 kept the model under in the browser's Cache API. */
const LEGACY_CACHE = `${PARAKEET_LEGACY_CACHE_PREFIX}${PARAKEET_REVISION}`;

/**
 * Runs `run` with a browser Cache API holding the old Parakeet copy and one
 * other cache, and returns the names it deleted. `failDelete` makes every
 * delete fail.
 */
const withBrowserCaches = async (
  run: () => Promise<unknown>,
  failDelete = false
): Promise<string[]> => {
  const removed: string[] = [];
  const globals = globalThis as { caches?: unknown };
  const before = globals.caches;
  globals.caches = {
    keys: () => Promise.resolve([LEGACY_CACHE, "something-else"]),
    delete: (name: string) => {
      if (failDelete) {
        return Promise.reject(new Error("storage is busy"));
      }
      removed.push(name);
      return Promise.resolve(true);
    },
  };
  try {
    await run();
  } finally {
    globals.caches = before;
  }
  return removed;
};

afterEach(() => {
  overrideParakeetBackend(null);
});

describe("Parakeet model files", () => {
  test("every file is downloaded from its pinned URL with its pinned size and hash", async () => {
    const { cache, downloads } = fakeCache();
    await fetchParakeetFiles("wasm", {}, cache);
    expect(downloads.map((options) => options.url)).toEqual(
      WASM_FILES.map(parakeetFileUrl)
    );
    expect(downloads.map((options) => options.expected)).toEqual(
      WASM_FILES.map((name) => PARAKEET_FILE_INFO[name])
    );
  });

  test("the files are read back from the cache at their pinned size", async () => {
    const { cache, reads } = fakeCache();
    const blobs = await fetchParakeetFiles("wasm", {}, cache);
    expect(Object.keys(blobs)).toEqual(WASM_FILES);
    expect(reads).toEqual(
      WASM_FILES.map((name) => [
        parakeetFileUrl(name),
        PARAKEET_FILE_INFO[name].bytes,
      ])
    );
  });

  test("progress counts the bytes of every file and ends at one", async () => {
    const { cache } = fakeCache();
    const seen: number[] = [];
    await fetchParakeetFiles(
      "wasm",
      { onProgress: (fraction) => seen.push(fraction) },
      cache
    );
    expect(seen.at(-1)).toBe(1);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.every((fraction) => fraction > 0 && fraction <= 1)).toBe(true);
  });

  test("the signal reaches every download", async () => {
    const { cache, downloads } = fakeCache();
    const controller = new AbortController();
    await fetchParakeetFiles("wasm", { signal: controller.signal }, cache);
    for (const options of downloads) {
      expect(options.signal).toBe(controller.signal);
    }
  });

  test("a cancelled download becomes a CancelledError", async () => {
    const { cache } = fakeCache();
    cache.download = () => Promise.reject(new HfError("hf:cancelled"));
    await expect(fetchParakeetFiles("wasm", {}, cache)).rejects.toBeInstanceOf(
      CancelledError
    );
  });

  test("an aborted signal stops before any file is read", async () => {
    const { cache, reads } = fakeCache();
    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchParakeetFiles("wasm", { signal: controller.signal }, cache)
    ).rejects.toBeInstanceOf(CancelledError);
    expect(reads).toEqual([]);
  });

  test("any other failure keeps its plain message", async () => {
    const { cache } = fakeCache();
    cache.download = () => Promise.reject(new HfError("hf:mismatch"));
    await expect(fetchParakeetFiles("wasm", {}, cache)).rejects.toThrow(
      "incomplete or damaged"
    );
  });

  test("the model reads as cached only with every file of this PC's backend", async () => {
    overrideParakeetBackend("wasm");
    const some = fakeCache(WASM_FILES.slice(1));
    expect(await isParakeetCached(some.cache)).toBe(false);
    const all = fakeCache(WASM_FILES);
    expect(await isParakeetCached(all.cache)).toBe(true);
  });

  test("delete removes the repo from the model cache and the old browser caches", async () => {
    const { cache, deleted } = fakeCache();
    const removed = await withBrowserCaches(() => deleteParakeetCache(cache));
    expect(deleted).toEqual([PARAKEET_REPO]);
    expect(removed).toEqual([LEGACY_CACHE]);
  });
});

describe("the copy versions before 2.0.11 kept", () => {
  test("is deleted once every file is in the model cache", async () => {
    const { cache } = fakeCache();
    const removed = await withBrowserCaches(() =>
      fetchParakeetFiles("wasm", {}, cache)
    );
    expect(removed).toEqual([LEGACY_CACHE]);
  });

  test("is kept when a download fails", async () => {
    const { cache } = fakeCache();
    cache.download = () => Promise.reject(new HfError("hf:network"));
    const removed = await withBrowserCaches(() =>
      fetchParakeetFiles("wasm", {}, cache).catch(() => undefined)
    );
    expect(removed).toEqual([]);
  });

  test("that cannot be deleted does not stop the model from loading", async () => {
    const { cache } = fakeCache();
    let blobs: Record<string, Blob> = {};
    await withBrowserCaches(async () => {
      blobs = await fetchParakeetFiles("wasm", {}, cache);
    }, true);
    expect(Object.keys(blobs)).toEqual(WASM_FILES);
  });
});
