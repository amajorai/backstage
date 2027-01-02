import { beforeEach, describe, expect, test } from "bun:test";
import { videoOf } from "@/studio/presets/edit-style/__tests__/samples";
import { waiting } from "@/studio/references/__tests__/samples";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { makeStyle } = await import("@/studio/references/make-style");
const actions = await import("@/studio/references/reference-actions");
const { STOPPED_PROBLEM } = await import("@/studio/references/reading-queue");
const { useReadingStore } = await import("@/studio/references/reading-store");
const { findCollection, findReference, useReferenceCollectionsStore } =
  await import("@/studio/references/references-store");
const { useEditStylesStore } = await import(
  "@/studio/presets/edit-style/edit-style-store"
);

const PIECE = 8 * 1024 * 1024;

const removedFolders = (): unknown[] =>
  fake.calls
    .filter(({ command }) => command === "studio_reference_remove")
    .map(({ args }) => args.referenceId);

const video = (name: string, size = 10): File =>
  new File([new Uint8Array(size).fill(7)], name, { lastModified: 1 });

// Without an answer about ffmpeg the background reading leaves every video
// waiting, so these tests see only what the actions do.
beforeEach(() => {
  fake.reset();
  fake.commands.set("studio_reference_remove", () => undefined);
  const empty = { presets: [], loaded: false, lock: null };
  useReferenceCollectionsStore.setState(empty);
  useEditStylesStore.setState(empty);
  useReadingStore.setState({ reading: null, copying: {}, toolsMissing: false });
});

describe("adding files from disk", () => {
  test("starts a collection and skips a file it already has", async () => {
    const first = await actions.addReferenceFiles({
      collectionId: null,
      collectionName: "Liked",
      files: [
        { path: "C:\\Videos\\Launch.mp4" },
        { path: "c:/videos/launch.mp4" },
      ],
    });
    expect(first.skipped).toBe(1);
    expect(first.added.map(({ title }) => title)).toEqual(["Launch"]);
    expect(findCollection(first.collectionId)?.name).toBe("Liked");

    const second = await actions.addReferenceFiles({
      collectionId: first.collectionId,
      files: [
        { path: "C:/Videos/Launch.mp4" },
        { path: "C:/Videos/Other.mp4", title: "The other one" },
      ],
    });
    expect(second.skipped).toBe(1);
    expect(second.added.map(({ title }) => title)).toEqual(["The other one"]);
    expect(findCollection(first.collectionId)?.value.references).toHaveLength(
      2
    );
  });

  test("says so when the collection is gone", async () => {
    await expect(
      actions.addReferenceFiles({
        collectionId: "gone",
        files: [{ path: "/a.mp4" }],
      })
    ).rejects.toThrow("This collection was deleted.");
  });
});

describe("dropping videos", () => {
  test("copies each file in pieces into its own folder", async () => {
    let writes = 0;
    fake.fsFault = (operation) => {
      writes += operation === "writeFile" ? 1 : 0;
    };
    const { added, problems, collectionId } = await actions.addDroppedVideos({
      collectionId: null,
      files: [video("Launch.MOV", PIECE + 5)],
    });
    expect(problems).toEqual([]);
    expect(writes).toBe(2);
    const [{ id }] = added;
    const path = `/app-data/references/${id}/source.mov`;
    expect(fake.files.get(path)?.byteLength).toBe(PIECE + 5);
    expect(findReference(collectionId, id)).toMatchObject({
      title: "Launch",
      status: "waiting",
      source: { type: "file", path },
    });
    expect(useReadingStore.getState().copying).toEqual({});
  });

  test("skips the same file, in one drop and in the next", async () => {
    const first = await actions.addDroppedVideos({
      collectionId: null,
      files: [video("a.mp4"), video("a.mp4"), video("b.mp4")],
    });
    expect(first.added).toHaveLength(2);
    expect(first.skipped).toBe(1);
    const second = await actions.addDroppedVideos({
      collectionId: first.collectionId,
      files: [video("b.mp4")],
    });
    expect(second.added).toEqual([]);
    expect(second.skipped).toBe(1);
  });

  test("a file that cannot be copied leaves nothing behind", async () => {
    fake.fsFault = (operation, path) => {
      if (operation === "writeFile" && path.endsWith(".mkv")) {
        throw new Error("no space left");
      }
    };
    const result = await actions.addDroppedVideos({
      collectionId: null,
      files: [video("full.mkv"), video("empty.mp4", 0), video("fine.mp4")],
    });
    expect(result.problems).toEqual([
      "empty.mp4 is empty.",
      "full.mkv could not be copied. Check that there is enough free space.",
    ]);
    expect(result.added.map(({ title }) => title)).toEqual(["fine"]);
    expect(findCollection(result.collectionId)?.value.references).toHaveLength(
      1
    );
    expect(removedFolders()).toHaveLength(1);
  });

  test("makes no collection when no file can be used", async () => {
    await actions.addDroppedVideos({
      collectionId: null,
      files: [video("empty.mp4", 0)],
    });
    await useReferenceCollectionsStore.getState().load();
    expect(useReferenceCollectionsStore.getState().presets).toEqual([]);
  });
});

describe("a video in a collection", () => {
  const add = async (...references: ReturnType<typeof waiting>[]) => {
    const collection = await useReferenceCollectionsStore
      .getState()
      .add("Liked", { references });
    return collection.id;
  };

  test("can be stopped while it waits and read again", async () => {
    const id = await add(waiting("a"));
    await actions.stopReference(id, "a");
    expect(findReference(id, "a")).toMatchObject({
      status: "failed",
      problem: STOPPED_PROBLEM,
    });
    await actions.retryReference(id, "a");
    const again = findReference(id, "a");
    expect(again?.status).toBe("waiting");
    expect(again?.problem).toBeUndefined();
  });

  test("is not read from half a copy", async () => {
    const half = {
      ...waiting("a"),
      status: "failed" as const,
      problem: actions.COPY_CUT_OFF_PROBLEM,
    };
    const id = await add(half);
    expect(actions.canRetry(half)).toBe(false);
    await actions.retryReference(id, "a");
    expect(findReference(id, "a")?.status).toBe("failed");
  });

  test("goes with its stills, alone or with the collection", async () => {
    const id = await add(waiting("a"), waiting("b"), waiting("c"));
    await actions.removeReference(id, "a");
    expect(findReference(id, "a")).toBeUndefined();
    expect(removedFolders()).toEqual(["a"]);
    await actions.deleteCollection(id);
    expect(findCollection(id)).toBeUndefined();
    expect(removedFolders()).toEqual(["a", "b", "c"]);
  });

  test("makes a style once it was read", async () => {
    const id = await add(waiting("a"));
    await expect(makeStyle(id)).rejects.toThrow(
      "None of these videos has been read yet"
    );
    const ready = await add(videoOf("b"));
    const first = await makeStyle(ready);
    const second = await makeStyle(ready);
    expect([first.name, second.name]).toEqual(["Liked", "Liked 2"]);
    expect(first.value.collectionId).toBe(ready);
    expect(useEditStylesStore.getState().presets).toHaveLength(2);
  });

  test("says when nothing in it was clear enough", async () => {
    const id = await add(videoOf("a", { confidence: 0.1, titles: [] }));
    await expect(makeStyle(id)).rejects.toThrow(
      "Nothing in these videos was clear enough"
    );
  });
});
