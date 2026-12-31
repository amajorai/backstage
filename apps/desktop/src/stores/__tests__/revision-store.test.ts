import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import type { Page } from "@/stores/use-editor-store";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";

const fake = await installFakeTauri();
const { useRevisionStore } = await import("@/stores/use-revision-store");
const { closeDb } = await import("@/lib/db");

const REVISIONS = `${APP_DATA_DIR}/revisions`;
const initial = useRevisionStore.getState();
const store = () => useRevisionStore.getState();
const page = (id: string) => ({ id }) as unknown as Page;
const work = (...pages: Page[]) => ({
  canvasHeight: 1350,
  canvasWidth: 1080,
  pages,
});

let clock = 1_000_000;
const tick = () => {
  clock += 1000;
  setSystemTime(new Date(clock));
};

afterEach(async () => {
  useRevisionStore.setState(initial, true);
  await closeDb();
  fake.reset();
  setSystemTime();
});

// The list holds the revisions of every project an image tab loaded, so the
// revision panel of one tab reads only its own project's part.
const namesOf = (projectId: string) =>
  store()
    .revisions.filter((r) => r.projectId === projectId)
    .map((r) => r.name);

const revisionFiles = (projectId: string) =>
  [...fake.files.keys()]
    .filter((path) => path.startsWith(`${REVISIONS}/${projectId}/`))
    .sort();

describe("useRevisionStore", () => {
  test("createRevision writes the pages with their canvas size and lists the revision newest first", async () => {
    tick();
    await store().createRevision("p1", work(page("a")), "First");
    tick();
    await store().createRevision("p1", work(page("b")), "Second");

    expect(store().revisions.map((r) => r.name)).toEqual(["Second", "First"]);
    const [newest] = store().revisions;
    expect(await store().restoreRevision(newest?.id ?? "", "p1")).toEqual(
      work(page("b"))
    );
  });

  test("a revision without a name gets one", async () => {
    tick();
    await store().createRevision("p1", work(page("a")));
    expect(store().revisions[0]?.name.length).toBeGreaterThan(0);
  });

  test("keeps the ten newest revisions per project and deletes the files of older ones", async () => {
    for (let i = 0; i < 12; i++) {
      tick();
      await store().createRevision("p1", work(page(`v${i}`)), `v${i}`);
    }
    tick();
    await store().createRevision("p2", work(page("other")), "other");

    await store().loadRevisions("p1");
    expect(namesOf("p1")).toEqual([
      "v11",
      "v10",
      "v9",
      "v8",
      "v7",
      "v6",
      "v5",
      "v4",
      "v3",
      "v2",
    ]);
    expect(revisionFiles("p1")).toHaveLength(10);
    const kept = new Set(
      store()
        .revisions.filter((r) => r.projectId === "p1")
        .map((r) => r.id)
    );
    for (const path of revisionFiles("p1")) {
      const id = path.slice(path.lastIndexOf("/") + 1, -".json".length);
      expect(kept.has(id)).toBe(true);
    }
    expect(namesOf("p2")).toEqual(["other"]);
    expect(store().revisions).toHaveLength(11);
  });

  test("when the pages cannot be written, no revision is listed", async () => {
    fake.fsFault = (operation) => {
      if (operation === "writeFile") {
        throw new Error("disk full");
      }
    };
    tick();
    await store().createRevision("p1", work(page("a")), "Lost");
    await store().loadRevisions("p1");
    expect(store().revisions).toEqual([]);
  });

  test("deleteRevision removes the file, the row and the list entry", async () => {
    tick();
    await store().createRevision("p1", work(page("a")), "A");
    tick();
    await store().createRevision("p1", work(page("b")), "B");
    const target = store().revisions.find((r) => r.name === "A");

    await store().deleteRevision(target?.id ?? "", "p1");

    expect(store().revisions.map((r) => r.name)).toEqual(["B"]);
    expect(revisionFiles("p1")).toHaveLength(1);
    await store().loadRevisions("p1");
    expect(store().revisions.map((r) => r.name)).toEqual(["B"]);
    expect(await store().restoreRevision(target?.id ?? "", "p1")).toBeNull();
  });

  test("reloading one project replaces only that project's part of the list", async () => {
    tick();
    await store().createRevision("p1", work(page("a")), "A");
    tick();
    await store().createRevision("p2", work(page("b")), "B");
    tick();
    await store().createRevision("p1", work(page("c")), "C");

    await store().loadRevisions("p1");
    await store().loadRevisions("p1");
    expect(namesOf("p1")).toEqual(["C", "A"]);
    expect(namesOf("p2")).toEqual(["B"]);
    expect(store().revisions).toHaveLength(3);
  });

  test("purging one project leaves other projects' revisions", async () => {
    tick();
    await store().createRevision("p1", work(page("a")), "A");
    tick();
    await store().createRevision("p2", work(page("b")), "B");

    await store().purgeProjectRevisions("p1");
    expect(namesOf("p1")).toEqual([]);
    expect(namesOf("p2")).toEqual(["B"]);
    expect(revisionFiles("p1")).toEqual([]);
    await store().loadRevisions("p2");
    expect(store().revisions.map((r) => r.name)).toEqual(["B"]);
    expect(revisionFiles("p2")).toHaveLength(1);

    await store().purgeAllRevisions();
    await store().loadRevisions("p2");
    expect(store().revisions).toEqual([]);
    expect(fake.dirs.has(REVISIONS)).toBe(false);
  });

  test("a failed load ends the loading state and keeps the current list", async () => {
    tick();
    await store().createRevision("p1", work(page("a")), "A");
    fake.sqlFault = (query) => {
      if (query.startsWith("SELECT")) {
        throw new Error("database is locked");
      }
    };
    await store().loadRevisions("p1");
    expect(store().isLoading).toBe(false);
    expect(store().revisions.map((r) => r.name)).toEqual(["A"]);
  });
});
