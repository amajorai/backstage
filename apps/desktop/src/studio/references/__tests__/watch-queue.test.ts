import { beforeEach, describe, expect, test } from "bun:test";
import { videoOf } from "@/studio/presets/edit-style/__tests__/samples";
import {
  VIDEO_A,
  VIDEO_B,
  waiting,
  waitingLink,
} from "@/studio/references/__tests__/samples";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { createWatchQueue } = await import(
  "@/studio/references/links/watch-queue"
);
const { WatchLaterError } = await import(
  "@/studio/references/links/watch-video"
);
const { STOPPED_PROBLEM } = await import("@/studio/references/reading-queue");
const { useReadingStore } = await import("@/studio/references/reading-store");
const { changeReference, findReference, useReferenceCollectionsStore } =
  await import("@/studio/references/references-store");

type WatchQueueDeps =
  import("@/studio/references/links/watch-queue").WatchQueueDeps;
type VideoReference = import("@/studio/references/types").VideoReference;
type ReferenceMeasurement =
  import("@/studio/references/types").ReferenceMeasurement;

const FOUND = videoOf("sample").measurement as ReferenceMeasurement;
const NOW = 1000;

/** The videos Gemini was asked about, in order. */
let watched: string[] = [];
/** What runs when a pause is over. */
let planned: { run: () => void; waitMs: number }[] = [];

const queueWith = (changes: Partial<WatchQueueDeps> = {}) =>
  createWatchQueue({
    mayWatch: () => true,
    hasKey: () => Promise.resolve(true),
    watch: ({ videoId }) => {
      watched.push(videoId);
      return Promise.resolve(FOUND);
    },
    now: () => NOW,
    later: (run, waitMs) => {
      const entry = { run, waitMs };
      planned.push(entry);
      return () => {
        planned = planned.filter((other) => other !== entry);
      };
    },
    ...changes,
  });

const collectionWith = async (
  ...references: VideoReference[]
): Promise<string> => {
  const { id } = await useReferenceCollectionsStore
    .getState()
    .add("Liked", { references });
  return id;
};

const pause = () => useReadingStore.getState().linksPaused;

/** Lets other work go on until something is so; fails after a while. */
const until = async (isSo: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 200 && !isSo(); turn += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  if (!isSo()) {
    throw new Error("It never came to that.");
  }
};

beforeEach(() => {
  fake.reset();
  useReferenceCollectionsStore.setState({
    presets: [],
    loaded: false,
    lock: null,
  });
  useReadingStore.setState({ watching: null, linksPaused: null });
  watched = [];
  planned = [];
});

describe("the line of links", () => {
  test("watches YouTube links, oldest first, and leaves files and other sites", async () => {
    const other: VideoReference = {
      ...waiting("other"),
      source: { type: "link", url: "https://vimeo.com/1" },
    };
    const id = await collectionWith(
      waiting("file"),
      other,
      waitingLink("b", VIDEO_B, 2),
      waitingLink("a", VIDEO_A, 1)
    );
    await queueWith().wake();
    expect(watched).toEqual([VIDEO_A, VIDEO_B]);
    expect(findReference(id, "a")).toMatchObject({
      status: "ready",
      durationMs: FOUND.durationMs,
      measurement: FOUND,
    });
    expect(findReference(id, "file")?.status).toBe("waiting");
    expect(findReference(id, "other")?.status).toBe("waiting");
  });

  test("sends nothing before the user agreed, and nothing without a key", async () => {
    const id = await collectionWith(waitingLink("a", VIDEO_A));
    await queueWith({ mayWatch: () => false }).wake();
    expect(pause()).toBeNull();
    await queueWith({ hasKey: () => Promise.resolve(false) }).wake();
    expect(pause()).toEqual({ reason: "key", until: null });
    expect(watched).toEqual([]);
    expect(findReference(id, "a")?.status).toBe("waiting");
  });

  test("one video that cannot be watched does not stop the rest", async () => {
    const id = await collectionWith(
      waitingLink("a", VIDEO_A, 1),
      waitingLink("b", VIDEO_B, 2)
    );
    await queueWith({
      watch: ({ videoId }) =>
        videoId === VIDEO_A
          ? Promise.reject(new Error("Gemini could not open this video."))
          : Promise.resolve(FOUND),
    }).wake();
    expect(findReference(id, "a")).toMatchObject({
      status: "failed",
      problem: "Gemini could not open this video.",
    });
    expect(findReference(id, "b")?.status).toBe("ready");
  });

  test("waits at a limit, then goes on", async () => {
    const id = await collectionWith(waitingLink("a", VIDEO_A));
    let limited = true;
    const queue = queueWith({
      watch: () =>
        limited
          ? Promise.reject(new WatchLaterError("minute", 90_000))
          : Promise.resolve(FOUND),
    });
    await queue.wake();
    expect(findReference(id, "a")?.status).toBe("waiting");
    expect(pause()).toEqual({ reason: "minute", until: NOW + 90_000 });
    expect(planned.map(({ waitMs }) => waitMs)).toEqual([90_000]);
    // A new link does not end the pause.
    await queue.wake();
    expect(findReference(id, "a")?.status).toBe("waiting");

    limited = false;
    planned[0].run();
    await queue.wake();
    await until(() => findReference(id, "a")?.status === "ready");
    expect(pause()).toBeNull();
  });

  test("a video Google keeps failing on gives up its turn", async () => {
    const id = await collectionWith(waitingLink("a", VIDEO_A));
    const queue = queueWith({
      watch: () => Promise.reject(new WatchLaterError("busy")),
    });
    for (let round = 0; round < 3; round += 1) {
      useReadingStore.setState({ linksPaused: null });
      await queue.wake();
    }
    expect(findReference(id, "a")?.status).toBe("failed");
  });

  test("goes on with a link that was being watched when the app closed", async () => {
    const id = await collectionWith({
      ...waitingLink("a", VIDEO_A),
      status: "reading",
    });
    fake.restart();
    useReferenceCollectionsStore.setState({
      presets: [],
      loaded: false,
      lock: null,
    });
    await queueWith().wake();
    expect(findReference(id, "a")?.status).toBe("ready");
  });

  /** A queue that is in the middle of a video until it is called off. */
  const inTheMiddle = async (mayWatch: () => boolean) => {
    const id = await collectionWith(waitingLink("a", VIDEO_A));
    const queue = queueWith({
      mayWatch,
      watch: (_video, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason));
        }),
    });
    const done = queue.wake();
    await until(() => findReference(id, "a")?.status === "reading");
    // One more turn, so that the video is really being asked about.
    await new Promise((resolve) => setTimeout(resolve, 0));
    return { id, queue, done };
  };

  test("stopping one video ends it; taking the agreement back only lets it wait", async () => {
    const stopped = await inTheMiddle(() => true);
    stopped.queue.stop("a");
    await stopped.done;
    expect(findReference(stopped.id, "a")).toMatchObject({
      status: "failed",
      problem: STOPPED_PROBLEM,
    });

    let agreed = true;
    const takenBack = await inTheMiddle(() => agreed);
    agreed = false;
    takenBack.queue.takeBack();
    await takenBack.done;
    expect(findReference(takenBack.id, "a")?.status).toBe("waiting");
  });

  test("an answer for a link that became a file is thrown away", async () => {
    const id = await collectionWith(waitingLink("a", VIDEO_A));
    await queueWith({
      watch: async () => {
        await changeReference(id, "a", () => waiting("a"));
        return FOUND;
      },
    }).wake();
    expect(findReference(id, "a")).toEqual(waiting("a"));
  });
});
