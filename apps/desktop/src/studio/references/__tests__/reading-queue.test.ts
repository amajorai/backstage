import { beforeEach, describe, expect, test } from "bun:test";
import { videoOf } from "@/studio/presets/edit-style/__tests__/samples";
import { rawVideo, waiting } from "@/studio/references/__tests__/samples";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { createReadingQueue, framesToKeep, posterOf, STOPPED_PROBLEM } =
  await import("@/studio/references/reading-queue");
const { useReadingStore } = await import("@/studio/references/reading-store");
const { deleteDroppedCopy } = await import(
  "@/studio/references/reference-files"
);
const { changeReferences, findReference, useReferenceCollectionsStore } =
  await import("@/studio/references/references-store");
const { VideoToolsMissingError } = await import("@/studio/lib/import-video");

type ReadingDeps = import("@/studio/references/reading-queue").ReadingDeps;
type VideoReference = import("@/studio/references/types").VideoReference;
type ReferenceMeasurement =
  import("@/studio/references/types").ReferenceMeasurement;

const FOUND = videoOf("sample").measurement as ReferenceMeasurement;

/** What the queue asked for, in order. */
let read: string[] = [];
let kept: { referenceId: string; keep: string[] }[] = [];
let cancelled: string[] = [];

const depsWith = (changes: Partial<ReadingDeps> = {}): ReadingDeps => ({
  ensureTools: () => Promise.resolve(),
  measureFile: ({ referenceId }) => {
    read.push(referenceId);
    return Promise.resolve(rawVideo());
  },
  cancelJob: (jobId) => {
    cancelled.push(jobId);
    return Promise.resolve();
  },
  keepFrames: (args) => {
    kept.push(args);
    return Promise.resolve();
  },
  findings: () => Promise.resolve(FOUND),
  deleteCopy: () => Promise.resolve(),
  ...changes,
});

const collectionWith = async (
  ...references: VideoReference[]
): Promise<string> => {
  const collection = await useReferenceCollectionsStore
    .getState()
    .add("Liked", { references });
  return collection.id;
};

/** Forgets what is in memory, as closing and opening the app does. */
const restart = (): void => {
  fake.restart();
  useReferenceCollectionsStore.setState({
    presets: [],
    loaded: false,
    lock: null,
  });
};

beforeEach(() => {
  fake.reset();
  restart();
  useReadingStore.setState({ reading: null, copying: {}, toolsMissing: false });
  read = [];
  kept = [];
  cancelled = [];
});

describe("the reading queue", () => {
  test("reads one video at a time, the oldest first, in every collection", async () => {
    let now = 0;
    let most = 0;
    await collectionWith(waiting("c", 3), waiting("a", 1));
    await collectionWith(waiting("b", 2));
    const queue = createReadingQueue(
      depsWith({
        measureFile: async ({ referenceId }) => {
          read.push(referenceId);
          now += 1;
          most = Math.max(most, now);
          await Promise.resolve();
          now -= 1;
          return rawVideo();
        },
      })
    );
    await Promise.all([queue.wake(), queue.wake()]);
    expect(read).toEqual(["a", "b", "c"]);
    expect(most).toBe(1);
  });

  test("saves the findings and keeps only the stills they use", async () => {
    const id = await collectionWith(waiting("a"));
    await createReadingQueue(depsWith()).wake();
    const done = findReference(id, "a");
    expect(done?.status).toBe("ready");
    expect(done?.durationMs).toBe(60_000);
    expect(done?.poster).toBe("f_00015000.jpg");
    expect(done?.measurement).toEqual(FOUND);
    expect(kept).toEqual([
      { referenceId: "a", keep: ["f_00015000.jpg", "0001.jpg"] },
    ]);
  });

  test("one video that fails does not stop the rest", async () => {
    const id = await collectionWith(waiting("a", 1), waiting("b", 2));
    await createReadingQueue(
      depsWith({
        measureFile: ({ referenceId }) =>
          referenceId === "a"
            ? Promise.reject("This file is not a video.")
            : Promise.resolve(rawVideo()),
      })
    ).wake();
    expect(findReference(id, "a")).toMatchObject({
      status: "failed",
      problem: "This file is not a video.",
    });
    expect(findReference(id, "b")?.status).toBe("ready");
  });

  test("never shows a programming error to the user", async () => {
    const id = await collectionWith(waiting("a"));
    await createReadingQueue(
      depsWith({
        findings: () => Promise.reject(new TypeError("x is undefined")),
      })
    ).wake();
    expect(findReference(id, "a")?.problem).toBe(
      "Something went wrong while reading this video."
    );
  });

  test("goes on with a video that was being read when the app closed", async () => {
    const id = await collectionWith({ ...waiting("a"), status: "reading" });
    restart();
    await createReadingQueue(depsWith()).wake();
    expect(read).toEqual(["a"]);
    expect(findReference(id, "a")?.status).toBe("ready");
  });

  test("stopping ends the video being read and goes on with the next", async () => {
    const id = await collectionWith(waiting("a", 1), waiting("b", 2));
    const queue = createReadingQueue(
      depsWith({
        measureFile: async ({ referenceId }) => {
          if (referenceId === "a") {
            await queue.stop("b");
            await queue.stop("a");
          }
          return rawVideo();
        },
      })
    );
    await queue.wake();
    expect(cancelled).toHaveLength(1);
    expect(findReference(id, "a")).toMatchObject({
      status: "failed",
      problem: STOPPED_PROBLEM,
    });
    expect(findReference(id, "b")?.status).toBe("ready");
  });

  test("a video removed while it is read does not come back", async () => {
    const deleted: string[] = [];
    const id = await collectionWith(waiting("a", 1), waiting("b", 2));
    await createReadingQueue(
      depsWith({
        measureFile: async ({ referenceId }) => {
          if (referenceId === "a") {
            await changeReferences(id, (references) =>
              references.filter((reference) => reference.id !== "a")
            );
          }
          return rawVideo();
        },
        deleteCopy: (reference) => {
          deleted.push(reference.id);
          return Promise.resolve();
        },
      })
    ).wake();
    expect(findReference(id, "a")).toBeUndefined();
    expect(findReference(id, "b")?.status).toBe("ready");
    expect(deleted).toEqual(["b"]);
  });

  test("waits while the video tools are missing", async () => {
    let ready = false;
    const id = await collectionWith(waiting("a"));
    const queue = createReadingQueue(
      depsWith({
        ensureTools: () =>
          ready
            ? Promise.resolve()
            : Promise.reject(new VideoToolsMissingError()),
      })
    );
    await queue.wake();
    expect(useReadingStore.getState().toolsMissing).toBe(true);
    expect(findReference(id, "a")?.status).toBe("waiting");
    ready = true;
    await queue.wake();
    expect(useReadingStore.getState().toolsMissing).toBe(false);
    expect(findReference(id, "a")?.status).toBe("ready");
  });

  test("the progress never goes back", async () => {
    const seen: number[] = [];
    await collectionWith(waiting("a"));
    await createReadingQueue(
      depsWith({
        findings: (_raw, _id, onProgress) => {
          for (const fraction of [0.5, 0.2, 1]) {
            onProgress(fraction);
            seen.push(useReadingStore.getState().reading?.fraction ?? -1);
          }
          return Promise.resolve(FOUND);
        },
      })
    ).wake();
    expect(seen[0]).toBeCloseTo(0.7);
    expect(seen[1]).toBeCloseTo(0.7);
    expect(seen[2]).toBeCloseTo(1);
    expect(useReadingStore.getState().reading).toBeNull();
  });

  test("deletes the copy of a dropped video once read, never a picked file", async () => {
    const copy = "/app-data/references/dropped/source.mp4";
    const picked = "/videos/own/source.mp4";
    fake.writeText(copy, "video");
    fake.writeText(picked, "video");
    await collectionWith(
      { ...waiting("dropped", 1), source: { type: "file", path: copy } },
      { ...waiting("picked", 2), source: { type: "file", path: picked } }
    );
    await createReadingQueue(
      depsWith({ deleteCopy: deleteDroppedCopy })
    ).wake();
    expect(fake.files.has(copy)).toBe(false);
    expect(fake.files.has(picked)).toBe(true);
  });
});

describe("the stills that are kept", () => {
  test("each is named once, also when it was listed twice", () => {
    expect(posterOf(rawVideo())).toBe("f_00015000.jpg");
    const keep = framesToKeep(FOUND, "0001.jpg");
    expect(keep).toEqual(["0001.jpg"]);
  });

  test("a video without stills has no poster", () => {
    expect(posterOf({ ...rawVideo(), frames: [] })).toBeUndefined();
  });
});
