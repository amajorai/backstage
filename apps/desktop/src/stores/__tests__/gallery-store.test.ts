import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import {
  decodeDataUrl,
  installFakeBrowser,
  sourceImage,
} from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";
import { until } from "@/test-support/until";

const browser = installFakeBrowser();
const fake = await installFakeTauri();
const THUMBS = `${APP_DATA_DIR}/thumbnails`;
const TRASH = `${APP_DATA_DIR}/trash`;
const sql = () => fake.sqlite("sqlite:gallery.db");
const rows = (query: string) => sql().query(query).all();

// An install from before the preview migration: one project with only its
// full image. The gallery loads and migrates it as soon as it is imported.
const { closeDb, getDb } = await import("@/lib/db");
await (await getDb()).execute(
  "INSERT INTO thumbnails (id, name, createdAt, updatedAt) VALUES ('old', 'Old', 1, 2)"
);
fake.writeText(`${THUMBS}/old/full.webp`, "3000x1500");
const { startGallery, useGalleryStore } = await import(
  "@/stores/use-gallery-store"
);
const { useTrashStore } = await import("@/stores/use-trash-store");
const { useArchiveStore } = await import("@/stores/use-archive-store");
const { useFolderStore } = await import("@/stores/use-folder-store");
const { deleteGalleryFolder } = await import(
  "@/components/gallery/delete-folder"
);
await import("@/stores/use-embedding-store");
// Bun loads a module once per run: when another test file imported these
// stores first, importing them here starts nothing. So the start up runs here
// on this file's database, whether or not the import also started it.
await Promise.all([
  startGallery(),
  useTrashStore.getState().loadFromDb(),
  useArchiveStore.getState().loadFromDb(),
  useFolderStore.getState().loadFolders(),
]);
await until(
  () =>
    browser.storage.get("previewMigrationV3") === "1" &&
    useTrashStore.getState().isLoaded &&
    useArchiveStore.getState().isLoaded,
  "gallery start up"
);
const atStartup = {
  ids: useGalleryStore.getState().thumbnails.map((t) => t.id),
  preview: fake.readText(`${THUMBS}/old/preview.webp`),
  cached: decodeDataUrl(
    useGalleryStore.getState().previewCache.get("old") ?? null
  ),
};

const blank = {
  galleryOf: useGalleryStore.getState(),
  trashOf: useTrashStore.getState(),
  archiveOf: useArchiveStore.getState(),
};
const gallery = () => useGalleryStore.getState();
const trash = () => useTrashStore.getState();

/** Empty stores, database and disk, so no test sees what another left. */
const resetAll = async () => {
  useGalleryStore.setState(
    { ...blank.galleryOf, thumbnails: [], previewCache: new Map() },
    true
  );
  useTrashStore.setState(
    { ...blank.trashOf, trashItems: [], previewCache: new Map() },
    true
  );
  useArchiveStore.setState(
    { ...blank.archiveOf, archiveItems: [], previewCache: new Map() },
    true
  );
  useFolderStore.setState({ folders: [] });
  await closeDb();
  fake.reset();
  browser.reset();
  setSystemTime();
};
// The start up state is checked from `atStartup`, not from the stores.
await resetAll();
afterEach(resetAll);

const T0 = Date.UTC(2026, 0, 1);
const at = (ms: number) => setSystemTime(new Date(T0 + ms));
const ids = () => gallery().thumbnails.map((t) => t.id);
const namesOnDisk = () =>
  rows("SELECT name FROM thumbnails ORDER BY name").map(
    (r) => (r as { name: string }).name
  );

describe("start up", () => {
  test("lists saved projects and regenerates old previews once", () => {
    expect(atStartup).toEqual({
      ids: ["old"],
      preview: "1920x960",
      cached: "1920x960",
    });
  });
});

describe("loadFromDb", () => {
  test("lists unarchived projects newest first with their folder", async () => {
    const db = await getDb();
    await db.execute(
      "INSERT INTO folders (id, name, createdAt) VALUES ('f1', 'Box', 1)"
    );
    await db.execute(
      "INSERT INTO thumbnails (id, name, createdAt, updatedAt, folderId, archivedAt) VALUES ('a', 'A', 1, 10, 'f1', NULL), ('b', 'B', 1, 30, NULL, NULL), ('c', 'C', 1, 20, NULL, 5)"
    );
    await gallery().loadFromDb();
    expect(gallery().thumbnails.map((t) => [t.id, t.folderId ?? null])).toEqual(
      [
        ["b", null],
        ["a", "f1"],
      ]
    );
    expect(gallery().isLoaded).toBe(true);
  });

  test("a database error is shown instead of an endless spinner", async () => {
    fake.sqlFault = (query) => {
      if (query.startsWith("SELECT")) {
        throw new Error("database disk image is malformed");
      }
    };
    await gallery().loadFromDb();
    expect(gallery().isLoaded).toBe(true);
    expect(gallery().dbError).toContain("malformed");
  });
});

describe("adding and saving", () => {
  test("addThumbnail stores the image, the row and a cached preview", async () => {
    at(5);
    const id = await gallery().addThumbnail(sourceImage(4000, 2000));
    expect(fake.readText(`${THUMBS}/${id}/full.webp`)).toBe("4000x2000");
    expect(
      rows("SELECT id, name, createdAt, updatedAt FROM thumbnails")
    ).toEqual([
      { id, name: "Thumbnail 1", createdAt: T0 + 5, updatedAt: T0 + 5 },
    ]);
    expect(decodeDataUrl(await gallery().loadPreviewForId(id))).toBe(
      "1920x960"
    );
    const second = await gallery().addThumbnail(sourceImage(10, 10), "Mine");
    expect(ids()).toEqual([second, id]);
    expect(gallery().thumbnails[0]?.name).toBe("Mine");
  });

  test("a failed insert is reported as a database error", async () => {
    fake.sqlFault = (query) => {
      if (query.startsWith("INSERT")) {
        throw new Error("database is locked");
      }
    };
    await gallery().addThumbnail(sourceImage(10, 10), "Lost");
    expect(gallery().dbError).toContain("database is locked");
  });

  test("saveProject creates a project once, then updates it and keeps its creation time", async () => {
    at(0);
    const id = await gallery().saveProject(
      null,
      "Draft",
      sourceImage(1280, 720),
      [],
      1280,
      720,
      { pages: [{ id: "page-1" }] }
    );
    expect(JSON.parse(fake.readText(`${THUMBS}/${id}/layers.json`))).toEqual({
      schemaVersion: 1,
      savedAt: T0,
      layers: [{ id: "page-1" }],
    });

    at(1000);
    expect(
      await gallery().saveProject(
        id,
        "Final",
        sourceImage(1920, 1080),
        [],
        1920,
        1080
      )
    ).toBe(id);
    expect(
      rows(
        "SELECT name, createdAt, updatedAt, canvasWidth, canvasHeight FROM thumbnails"
      )
    ).toEqual([
      {
        name: "Final",
        createdAt: T0,
        updatedAt: T0 + 1000,
        canvasWidth: 1920,
        canvasHeight: 1080,
      },
    ]);
    expect(gallery().thumbnails).toHaveLength(1);
    expect(decodeDataUrl(gallery().previewCache.get(id) ?? null)).toBe(
      "1920x1080"
    );
  });

  test("rename and folder changes reach the database", async () => {
    const id = await gallery().addThumbnail(sourceImage(10, 10), "A");
    at(50);
    await gallery().updateThumbnailName(id, "Renamed");
    await gallery().setThumbnailFolder(id, "folder-1");
    expect(rows("SELECT name, folderId, updatedAt FROM thumbnails")).toEqual([
      { name: "Renamed", folderId: "folder-1", updatedAt: T0 + 50 },
    ]);
    await gallery().setThumbnailFolder(id, null);
    await gallery().loadFromDb();
    expect(gallery().thumbnails[0]).toMatchObject({
      name: "Renamed",
      folderId: null,
    });
  });
});

describe("deleting a folder", () => {
  // Regression: the projects kept the deleted folder until a restart, so they
  // showed neither in a folder nor under "No folder".
  test("its projects count as unfiled at once, others keep their folder", async () => {
    const { createFolder } = useFolderStore.getState();
    const box = await createFolder("Box");
    const other = await createFolder("Other");
    const a = await gallery().addThumbnail(sourceImage(10, 10), "A");
    const b = await gallery().addThumbnail(sourceImage(10, 10), "B");
    await gallery().setThumbnailFolder(a, box.id);
    await gallery().setThumbnailFolder(b, other.id);
    expect(await deleteGalleryFolder(box.id)).toBe(true);
    expect(gallery().thumbnails.map((t) => [t.id, t.folderId])).toEqual([
      [b, other.id],
      [a, null],
    ]);
  });

  test("a folder that cannot be deleted keeps its projects", async () => {
    const box = await useFolderStore.getState().createFolder("Box");
    const a = await gallery().addThumbnail(sourceImage(10, 10), "A");
    await gallery().setThumbnailFolder(a, box.id);
    fake.sqlFault = () => {
      throw new Error("database is locked");
    };
    expect(await deleteGalleryFolder(box.id)).toBe(false);
    expect(gallery().thumbnails[0]?.folderId).toBe(box.id);
  });
});

describe("duplicating", () => {
  test("a duplicate stays in the folder of its original", async () => {
    const id = await gallery().addThumbnail(sourceImage(10, 10), "A");
    await gallery().setThumbnailFolder(id, "folder-1");
    await gallery().duplicateThumbnail(id);
    expect(gallery().thumbnails[0]?.folderId).toBe("folder-1");
    expect(rows("SELECT folderId FROM thumbnails")).toEqual([
      { folderId: "folder-1" },
      { folderId: "folder-1" },
    ]);
  });

  test("a duplicate copies image and layers under a new id", async () => {
    const id = await gallery().saveProject(
      null,
      "Poster",
      sourceImage(100, 50),
      [{ id: "layer" } as never],
      100,
      50
    );
    await gallery().duplicateThumbnail(id);
    const [copy] = gallery().thumbnails;
    expect(copy?.name).toBe("Poster Copy");
    expect(copy?.id).not.toBe(id);
    expect<unknown>(await gallery().loadLayerDataForId(copy?.id ?? "")).toEqual(
      [{ id: "layer" }]
    );
    expect(namesOnDisk()).toEqual(["Poster", "Poster Copy"]);
  });

  test("a batch skips projects whose image is gone and names copies (Copy)", async () => {
    const a = await gallery().addThumbnail(sourceImage(10, 10), "A");
    const b = await gallery().addThumbnail(sourceImage(10, 10), "B");
    fake.files.delete(`${THUMBS}/${b}/full.webp`);
    expect(await gallery().duplicateThumbnailsBatch([a, b, "unknown"])).toBe(1);
    expect(namesOnDisk()).toEqual(["A", "A (Copy)", "B"]);
  });

  test("a project whose layers cannot be read gets no flat copy", async () => {
    const id = await gallery().addThumbnail(sourceImage(10, 10), "Damaged");
    fake.writeText(`${THUMBS}/${id}/layers.json`, '{"schemaVersion":1,"lay');
    const before = fake.files.size;
    expect(await gallery().duplicateThumbnail(id)).toBe(0);
    expect(namesOnDisk()).toEqual(["Damaged"]);
    expect(fake.files.size).toBe(before);
  });

  test("a batch whose insert fails leaves no copies in the database", async () => {
    const a = await gallery().addThumbnail(sourceImage(10, 10), "A");
    fake.sqlFault = (query) => {
      if (query.startsWith("INSERT")) {
        throw new Error("disk I/O error");
      }
    };
    await gallery().duplicateThumbnailsBatch([a]);
    fake.sqlFault = null;
    expect(namesOnDisk()).toEqual(["A"]);
    expect(gallery().dbError).toContain("disk I/O error");
  });
});

describe("trash", () => {
  // Regression: BEGIN, the write and COMMIT could each run on another
  // connection of the SQL plugin. The one left open kept the database locked,
  // and "Restore everything" hung.
  test("batches never begin a transaction of their own", async () => {
    const a = await gallery().addThumbnail(sourceImage(10, 10), "A");
    const b = await gallery().addThumbnail(sourceImage(10, 10), "B");
    const statements: string[] = [];
    fake.sqlFault = (query) => {
      statements.push(query.trim().split(" ")[0] ?? "");
    };
    await gallery().duplicateThumbnailsBatch([a, b]);
    await gallery().deleteThumbnailsBatch([a, b]);
    expect(statements).toEqual(["INSERT", "INSERT", "DELETE"]);
    expect(namesOnDisk()).toEqual(["A (Copy)", "B (Copy)"]);
  });

  test("delete moves files and row to the trash and drops the embedding", async () => {
    fake.commands.set("delete_embeddings_batch", () => undefined);
    const id = await gallery().addThumbnail(sourceImage(10, 10), "Bin me");
    await gallery().deleteThumbnail(id);

    expect(ids()).toEqual([]);
    expect(rows("SELECT id FROM thumbnails")).toEqual([]);
    expect(rows("SELECT id, name FROM trash")).toEqual([
      { id, name: "Bin me" },
    ]);
    expect(fake.readText(`${TRASH}/${id}/full.webp`)).toBe("10x10");
    expect(trash().trashItems.map((t) => t.id)).toEqual([id]);
    await until(
      () => fake.calls.some((c) => c.command === "delete_embeddings_batch"),
      "embedding removal"
    );
    expect(
      fake.calls.find((c) => c.command === "delete_embeddings_batch")?.args
    ).toEqual({ projectIds: [id] });
  });

  test("a batch delete that cannot write the trash keeps every project where it was", async () => {
    const a = await gallery().addThumbnail(sourceImage(10, 10), "A");
    const b = await gallery().addThumbnail(sourceImage(10, 10), "B");
    fake.sqlFault = (query) => {
      if (query.startsWith("INSERT INTO trash")) {
        throw new Error("database is locked");
      }
    };
    await expect(gallery().deleteThumbnailsBatch([a, b])).rejects.toThrow(
      "database is locked"
    );
    expect(ids()).toEqual([b, a]);
    expect(namesOnDisk()).toEqual(["A", "B"]);
    expect(fake.readText(`${THUMBS}/${a}/full.webp`)).toBe("10x10");
    expect(trash().trashItems).toEqual([]);
  });

  // Regression: the single delete ignored a failed trash insert and then
  // deleted the gallery row, so after a restart the project was in neither
  // list while its files sat in the trash folder.
  test("a single delete that cannot write the trash keeps the project", async () => {
    const id = await gallery().addThumbnail(sourceImage(10, 10), "Keep");
    fake.sqlFault = (query) => {
      if (query.startsWith("INSERT INTO trash")) {
        throw new Error("database is locked");
      }
    };
    await gallery().deleteThumbnail(id);
    fake.sqlFault = null;
    expect(ids()).toEqual([id]);
    expect(rows("SELECT id FROM thumbnails")).toEqual([{ id }]);
    expect(rows("SELECT id FROM trash")).toEqual([]);
    expect(fake.readText(`${THUMBS}/${id}/full.webp`)).toBe("10x10");
    expect(trash().trashItems).toEqual([]);
  });

  test("restoring from the trash puts the row back with its original times", async () => {
    await gallery().restoreThumbnail({
      id: "t1",
      name: "Back",
      originalCreatedAt: 11,
      originalUpdatedAt: 22,
      canvasWidth: 640,
      canvasHeight: 480,
    });
    expect(ids()).toEqual(["t1"]);
    expect(rows("SELECT * FROM thumbnails")).toEqual([
      expect.objectContaining({
        id: "t1",
        name: "Back",
        createdAt: 11,
        updatedAt: 22,
        canvasWidth: 640,
        canvasHeight: 480,
      }),
    ]);
  });
});

describe("archive", () => {
  test("archiving hides a project from the gallery until it is restored", async () => {
    at(7);
    const id = await gallery().addThumbnail(sourceImage(10, 10), "Old work");
    await gallery().setThumbnailFolder(id, "folder-1");
    expect(await gallery().archiveThumbnail(id)).toBe(true);
    expect(ids()).toEqual([]);
    expect(rows("SELECT archivedAt FROM thumbnails")).toEqual([
      { archivedAt: T0 + 7 },
    ]);
    await gallery().loadFromDb();
    expect(ids()).toEqual([]);

    const [item] = await useArchiveStore.getState().unarchiveItemsBatch([id]);
    await gallery().restoreFromArchive(item as never);
    expect(ids()).toEqual([id]);
    expect(gallery().thumbnails[0]?.folderId).toBe("folder-1");
    await gallery().loadFromDb();
    expect(ids()).toEqual([id]);
  });

  // Regression: the gallery dropped the projects from its list before the
  // archive wrote them; when that write failed the archive also dropped them,
  // so they vanished from both lists until the app restarted.
  test("a failed batch archive keeps the projects in the gallery", async () => {
    const a = await gallery().addThumbnail(sourceImage(10, 10), "A");
    fake.sqlFault = (query) => {
      if (query.startsWith("UPDATE thumbnails SET archivedAt")) {
        throw new Error("database is locked");
      }
    };
    await expect(gallery().archiveThumbnailsBatch([a])).rejects.toThrow(
      "database is locked"
    );
    expect(ids()).toEqual([a]);
    expect(useArchiveStore.getState().archiveItems).toEqual([]);
  });

  test("a failed single archive keeps the project in the gallery only", async () => {
    const a = await gallery().addThumbnail(sourceImage(10, 10), "A");
    fake.sqlFault = (query) => {
      if (query.startsWith("UPDATE thumbnails SET archivedAt")) {
        throw new Error("database is locked");
      }
    };
    expect(await gallery().archiveThumbnail(a)).toBe(false);
    expect(ids()).toEqual([a]);
    expect(useArchiveStore.getState().archiveItems).toEqual([]);
    fake.sqlFault = null;
    expect(rows("SELECT archivedAt FROM thumbnails")).toEqual([
      { archivedAt: null },
    ]);
  });
});

describe("sorting and lazy loading", () => {
  test("sort field and order are kept", () => {
    gallery().setSortField("name");
    gallery().setSortOrder("asc");
    expect(gallery()).toMatchObject({ sortField: "name", sortOrder: "asc" });
  });

  test("a preview is read from disk once and then served from the cache", async () => {
    fake.writeText(`${THUMBS}/p/preview.webp`, "pv");
    expect(await gallery().loadPreviewForId("p")).toBe(
      `data:image/webp;base64,${btoa("pv")}`
    );
    fake.files.delete(`${THUMBS}/p/preview.webp`);
    expect(await gallery().loadPreviewForId("p")).toBe(
      `data:image/webp;base64,${btoa("pv")}`
    );
    expect(await gallery().loadPreviewForId("missing")).toBeNull();
    expect(gallery().previewCache.has("missing")).toBe(false);
  });
});
