import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";
import { until } from "@/test-support/until";

const fake = await installFakeTauri();
const { closeDb, getDb } = await import("@/lib/db");
const { TRASH_RETENTION_MS, useTrashStore } = await import(
  "@/stores/use-trash-store"
);
const { useRevisionStore } = await import("@/stores/use-revision-store");
const { loadRecovery, saveRecovery } = await import("@/lib/revision-storage");
await until(() => useTrashStore.getState().isLoaded, "trash start up");

const THUMBS = `${APP_DATA_DIR}/thumbnails`;
const TRASH = `${APP_DATA_DIR}/trash`;
const T0 = Date.UTC(2026, 2, 1);
const DAY = 24 * 60 * 60 * 1000;
const blank = useTrashStore.getState();
const trash = () => useTrashStore.getState();
const rows = (query: string) =>
  fake.sqlite("sqlite:gallery.db").query(query).all();
const revisionOwners = () =>
  rows("SELECT projectId FROM project_revisions ORDER BY projectId").map(
    (r) => (r as { projectId: string }).projectId
  );
const trashIds = () =>
  rows("SELECT id FROM trash ORDER BY id").map((r) => (r as { id: string }).id);

/** Empty store, database and disk, so no test sees what another left. */
const resetAll = async () => {
  useTrashStore.setState(
    { ...blank, trashItems: [], previewCache: new Map() },
    true
  );
  await closeDb();
  fake.reset();
  setSystemTime();
};
await resetAll();
afterEach(resetAll);

const project = (id: string) => ({
  id,
  name: `Project ${id}`,
  createdAt: 100,
  updatedAt: 200,
  canvasWidth: 1280,
  canvasHeight: 720,
});
const onDiskProject = (id: string) => {
  fake.writeText(`${THUMBS}/${id}/full.webp`, `full ${id}`);
  fake.writeText(`${THUMBS}/${id}/preview.webp`, `preview ${id}`);
};
const failOn = (prefix: string) => {
  fake.sqlFault = (query) => {
    if (query.startsWith(prefix)) {
      throw new Error("database is locked");
    }
  };
};

/** A folder another program holds open: it cannot be moved or deleted. */
const failMoving = (folder: string) => {
  fake.fsFault = (operation, path) => {
    if ((operation === "rename" || operation === "remove") && path === folder) {
      throw new Error("Access is denied");
    }
  };
};

describe("moving to the trash", () => {
  test("moves the folder, records the deletion time and keeps the original times", async () => {
    setSystemTime(new Date(T0));
    onDiskProject("a");
    await trash().moveToTrash(project("a"));

    expect(fake.dirs.has(`${THUMBS}/a`)).toBe(false);
    expect(fake.readText(`${TRASH}/a/full.webp`)).toBe("full a");
    expect(rows("SELECT * FROM trash")).toEqual([
      {
        id: "a",
        name: "Project a",
        deletedAt: T0,
        originalCreatedAt: 100,
        originalUpdatedAt: 200,
        canvasWidth: 1280,
        canvasHeight: 720,
      },
    ]);
    expect(await trash().loadPreviewForId("a")).toBe(
      `data:image/webp;base64,${btoa("preview a")}`
    );
  });

  test("a batch keeps its order through distinct deletion times", async () => {
    setSystemTime(new Date(T0));
    await getDb();
    await trash().moveToTrashBatch([project("a"), project("b")]);
    await trash().loadFromDb();
    expect(trash().trashItems.map((t) => [t.id, t.deletedAt])).toEqual([
      ["b", T0 + 1],
      ["a", T0],
    ]);
  });

  test("a batch that cannot be recorded puts the files back and throws", async () => {
    onDiskProject("a");
    onDiskProject("b");
    failOn("INSERT INTO trash");
    await expect(
      trash().moveToTrashBatch([project("a"), project("b")])
    ).rejects.toThrow("database is locked");
    expect(fake.readText(`${THUMBS}/a/full.webp`)).toBe("full a");
    expect(fake.readText(`${THUMBS}/b/full.webp`)).toBe("full b");
    expect(fake.dirs.has(`${TRASH}/a`)).toBe(false);
    expect(trash().trashItems).toEqual([]);
  });

  test("a batch of which one folder cannot be moved puts all of it back", async () => {
    onDiskProject("a");
    onDiskProject("b");
    failMoving(`${THUMBS}/b`);
    await expect(
      trash().moveToTrashBatch([project("a"), project("b")])
    ).rejects.toThrow("could not be moved");
    expect(fake.readText(`${THUMBS}/a/full.webp`)).toBe("full a");
    expect(fake.readText(`${THUMBS}/b/full.webp`)).toBe("full b");
    expect(trash().trashItems).toEqual([]);
  });

  test("an empty batch does nothing", async () => {
    await trash().moveToTrashBatch([]);
    expect(trash().trashItems).toEqual([]);
  });
});

describe("restoring", () => {
  test("puts the files back, forgets the trash row and returns the record", async () => {
    onDiskProject("a");
    onDiskProject("b");
    await trash().moveToTrashBatch([project("a"), project("b")]);

    const restored = await trash().restoreFromTrash("a");
    expect(restored).toMatchObject({
      id: "a",
      originalCreatedAt: 100,
      originalUpdatedAt: 200,
    });
    expect(fake.readText(`${THUMBS}/a/preview.webp`)).toBe("preview a");
    expect(trashIds()).toEqual(["b"]);
    expect(trash().trashItems.map((t) => t.id)).toEqual(["b"]);
  });

  test("a project whose files cannot be moved stays in the trash", async () => {
    onDiskProject("a");
    onDiskProject("b");
    await trash().moveToTrashBatch([project("a"), project("b")]);
    failMoving(`${TRASH}/b`);

    const restored = await trash().restoreFromTrashBatch(["a", "b"]);
    expect(restored.map((t) => t.id)).toEqual(["a"]);
    expect(trashIds()).toEqual(["b"]);
    expect(trash().trashItems.map((t) => t.id)).toEqual(["b"]);
    expect(await trash().restoreFromTrash("b")).toBeNull();

    fake.fsFault = null;
    expect(await trash().restoreFromTrash("b")).toMatchObject({ id: "b" });
    expect(fake.readText(`${THUMBS}/b/full.webp`)).toBe("full b");
    expect(trashIds()).toEqual([]);
  });

  test("an id that is not in the trash returns null and changes nothing", async () => {
    await trash().moveToTrash(project("a"));
    expect(await trash().restoreFromTrash("zzz")).toBeNull();
    expect(trashIds()).toEqual(["a"]);
  });

  test("a batch restore returns every restored record", async () => {
    await trash().moveToTrashBatch([project("a"), project("b")]);
    const restored = await trash().restoreFromTrashBatch(["a", "b"]);
    expect(restored.map((t) => t.id).sort()).toEqual(["a", "b"]);
    expect(trashIds()).toEqual([]);
    expect(await trash().restoreFromTrashBatch([])).toEqual([]);
  });

  test("a batch restore whose row delete fails throws so the caller can stop", async () => {
    await trash().moveToTrashBatch([project("a")]);
    failOn("DELETE FROM trash");
    await expect(trash().restoreFromTrashBatch(["a"])).rejects.toThrow(
      "database is locked"
    );
  });
});

describe("deleting for good", () => {
  test("deletes one item's files and row", async () => {
    onDiskProject("a");
    onDiskProject("b");
    await trash().moveToTrashBatch([project("a"), project("b")]);
    await trash().deletePermanently("a");
    expect(fake.dirs.has(`${TRASH}/a`)).toBe(false);
    expect(fake.readText(`${TRASH}/b/full.webp`)).toBe("full b");
    expect(trashIds()).toEqual(["b"]);
  });

  test("a project whose files cannot be deleted stays in the trash", async () => {
    onDiskProject("a");
    onDiskProject("b");
    await trash().moveToTrashBatch([project("a"), project("b")]);
    failMoving(`${TRASH}/a`);
    expect(await trash().emptyTrash()).toBe(1);
    expect(trashIds()).toEqual(["a"]);
    expect(trash().trashItems.map((t) => t.id)).toEqual(["a"]);
  });

  test("the saved versions and the recovery copy go too, and only of that project", async () => {
    const work = {
      canvasHeight: 720,
      canvasWidth: 1280,
      pages: [{ id: "page", layers: [] }],
    };
    for (const id of ["a", "b"]) {
      onDiskProject(id);
      await useRevisionStore.getState().createRevision(id, work, "First");
      await saveRecovery(id, work);
    }
    await trash().moveToTrash(project("a"));
    expect(revisionOwners()).toEqual(["a", "b"]);

    await trash().deletePermanently("a");
    expect(revisionOwners()).toEqual(["b"]);
    const left = [...fake.files.keys()].filter(
      (path) => path.includes("/a/") || path.endsWith("/a.json")
    );
    expect(left).toEqual([]);
    expect(await loadRecovery("b")).not.toBeNull();
  });

  test("a project whose saved versions cannot be deleted stays in the trash, whole", async () => {
    const { createRevision } = useRevisionStore.getState();
    for (const id of ["a", "b"]) {
      onDiskProject(id);
      await createRevision(
        id,
        { canvasHeight: 720, canvasWidth: 1280, pages: [] },
        "First"
      );
    }
    await trash().moveToTrashBatch([project("a"), project("b")]);
    failMoving(`${APP_DATA_DIR}/revisions/a`);

    expect(await trash().emptyTrash()).toBe(1);
    expect(trashIds()).toEqual(["a"]);
    expect(trash().trashItems.map((t) => t.id)).toEqual(["a"]);
    expect(fake.readText(`${TRASH}/a/full.webp`)).toBe("full a");
    expect(revisionOwners()).toEqual(["a"]);

    fake.fsFault = null;
    expect(await trash().deletePermanently("a")).toBe(1);
    expect(trashIds()).toEqual([]);
    expect(revisionOwners()).toEqual([]);
  });

  test("a project that is back in the gallery keeps its versions", async () => {
    onDiskProject("a");
    await useRevisionStore
      .getState()
      .createRevision(
        "a",
        { canvasHeight: 720, canvasWidth: 1280, pages: [] },
        "First"
      );
    await trash().moveToTrash(project("a"));
    failOn("DELETE FROM trash");
    await trash().restoreFromTrash("a");
    fake.sqlFault = null;

    // The old row is still there after the next start, and expires
    await trash().loadFromDb();
    await trash().deletePermanently("a");
    expect(trashIds()).toEqual([]);
    expect(revisionOwners()).toEqual(["a"]);
    expect(fake.readText(`${THUMBS}/a/full.webp`)).toBe("full a");
  });

  test("a batch delete with a failing row delete throws", async () => {
    await trash().moveToTrashBatch([project("a")]);
    failOn("DELETE FROM trash");
    await expect(trash().deletePermanentlyBatch(["a"])).rejects.toThrow(
      "database is locked"
    );
  });

  test("emptying the trash removes every file and row", async () => {
    onDiskProject("a");
    onDiskProject("b");
    await trash().moveToTrashBatch([project("a"), project("b")]);
    await trash().emptyTrash();
    expect(trashIds()).toEqual([]);
    expect([...fake.files.keys()]).toEqual([]);
    expect(trash().trashItems).toEqual([]);
  });
});

describe("expiry after 30 days", () => {
  test("items older than the retention are deleted, newer ones stay", async () => {
    setSystemTime(new Date(T0));
    onDiskProject("old");
    onDiskProject("new");
    await trash().moveToTrash(project("old"));
    setSystemTime(new Date(T0 + 10 * DAY));
    await trash().moveToTrash(project("new"));

    setSystemTime(new Date(T0 + TRASH_RETENTION_MS));
    await trash().cleanupExpired();
    expect(trashIds()).toEqual(["new", "old"]);

    setSystemTime(new Date(T0 + TRASH_RETENTION_MS + 1));
    await trash().cleanupExpired();
    expect(trashIds()).toEqual(["new"]);
    expect(trash().trashItems.map((t) => t.id)).toEqual(["new"]);
    expect(fake.dirs.has(`${TRASH}/old`)).toBe(false);
    expect(fake.readText(`${TRASH}/new/full.webp`)).toBe("full new");
  });

  test("loading the trash also clears what expired while the app was closed", async () => {
    const db = await getDb();
    await db.execute(
      "INSERT INTO trash (id, name, deletedAt, originalCreatedAt, originalUpdatedAt) VALUES ('stale', 'S', $1, 1, 1), ('fresh', 'F', $2, 1, 1)",
      [T0 - 31 * DAY, T0 - DAY]
    );
    fake.writeText(`${TRASH}/stale/full.webp`, "x");
    setSystemTime(new Date(T0));

    await trash().loadFromDb();
    await until(() => trashIds().length === 1, "expired cleanup");

    expect(trashIds()).toEqual(["fresh"]);
    expect(fake.dirs.has(`${TRASH}/stale`)).toBe(false);
  });

  test("a trash that cannot be read still counts as loaded", async () => {
    useTrashStore.setState({ isLoaded: false });
    failOn("SELECT");
    await trash().loadFromDb();
    expect(trash().isLoaded).toBe(true);
  });
});
