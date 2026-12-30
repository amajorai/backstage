import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";
import { until } from "@/test-support/until";

const fake = await installFakeTauri();
const { closeDb, getDb } = await import("@/lib/db");
const { useArchiveStore } = await import("@/stores/use-archive-store");
await until(() => useArchiveStore.getState().isLoaded, "archive start up");

const T0 = Date.UTC(2026, 3, 1);
const blank = useArchiveStore.getState();
const archive = () => useArchiveStore.getState();
const rows = (query: string) =>
  fake.sqlite("sqlite:gallery.db").query(query).all();

/** Empty store, database and disk, so no test sees what another left. */
const resetAll = async () => {
  useArchiveStore.setState(
    {
      ...blank,
      archiveItems: [],
      archiveFolders: [],
      previewCache: new Map(),
    },
    true
  );
  await closeDb();
  fake.reset();
  setSystemTime();
};
await resetAll();
afterEach(resetAll);

/** Gallery rows the archive works on. */
const seed = async (...ids: string[]) => {
  const db = await getDb();
  for (const id of ids) {
    await db.execute(
      "INSERT INTO thumbnails (id, name, createdAt, updatedAt) VALUES ($1, $2, 1, 2)",
      [id, `Project ${id}`]
    );
  }
};
const project = (id: string, archiveFolderId?: string | null) => ({
  id,
  name: `Project ${id}`,
  createdAt: 1,
  updatedAt: 2,
  archiveFolderId,
});
const archiveColumns = () =>
  rows("SELECT id, archivedAt, archiveFolderId FROM thumbnails ORDER BY id");
const failOn = (prefix: string) => {
  fake.sqlFault = (query) => {
    if (query.startsWith(prefix)) {
      throw new Error("database is locked");
    }
  };
};

describe("archiving and unarchiving", () => {
  test("archiving stamps the time and folder; loading lists newest first", async () => {
    setSystemTime(new Date(T0));
    await seed("a", "b", "c");
    await archive().archiveItem(project("a", "f1"));
    await archive().archiveItemsBatch([project("b"), project("c")]);

    expect(archiveColumns()).toEqual([
      { id: "a", archivedAt: T0, archiveFolderId: "f1" },
      { id: "b", archivedAt: T0, archiveFolderId: null },
      { id: "c", archivedAt: T0 + 1, archiveFolderId: null },
    ]);
    useArchiveStore.setState({ archiveItems: [] });
    await archive().loadFromDb();
    expect(archive().archiveItems.map((a) => a.id)).toEqual(["c", "a", "b"]);
  });

  test("a failed batch archive takes the items back out and throws", async () => {
    await seed("a");
    failOn("UPDATE thumbnails SET archivedAt");
    await expect(archive().archiveItemsBatch([project("a")])).rejects.toThrow(
      "database is locked"
    );
    expect(archive().archiveItems).toEqual([]);
  });

  // Regression: the first archive action starts the store, and the list it was
  // still reading took the project out of the page again until a restart.
  test("a project archived while the list is read stays in it", async () => {
    await seed("a");
    const reading = archive().loadFromDb();
    await archive().archiveItemsBatch([project("a")]);
    await reading;
    expect(archive().archiveItems.map((a) => a.id)).toEqual(["a"]);
  });

  // Regression: each project was written on its own, so the first ones were
  // archived while the message said that all are still in the gallery.
  test("when one of a selection cannot be archived, none is", async () => {
    await seed("a", "b");
    fake
      .sqlite("sqlite:gallery.db")
      .run(
        "CREATE TRIGGER no_b BEFORE UPDATE ON thumbnails WHEN NEW.id = 'b' BEGIN SELECT RAISE(ABORT, 'not now'); END"
      );
    await expect(
      archive().archiveItemsBatch([project("a"), project("b")])
    ).rejects.toThrow("not now");
    expect(
      rows("SELECT id FROM thumbnails WHERE archivedAt IS NOT NULL")
    ).toEqual([]);
    expect(archive().archiveItems).toEqual([]);
  });

  test("unarchive clears the archive columns and returns the item", async () => {
    await seed("a", "b");
    await archive().archiveItemsBatch([project("a", "f1"), project("b")]);
    const item = await archive().unarchiveItem("a");
    expect(item?.id).toBe("a");
    expect(archiveColumns()[0]).toEqual({
      id: "a",
      archivedAt: null,
      archiveFolderId: null,
    });
    expect(archive().archiveItems.map((a) => a.id)).toEqual(["b"]);
    expect(await archive().unarchiveItem("a")).toBeNull();
  });

  test("unarchiveAll brings back everything", async () => {
    await seed("a", "b");
    await archive().archiveItemsBatch([project("a"), project("b")]);
    const back = await archive().unarchiveAll();
    expect(back.map((a) => a.id).sort()).toEqual(["a", "b"]);
    expect(
      rows("SELECT id FROM thumbnails WHERE archivedAt IS NOT NULL")
    ).toEqual([]);
    expect(archive().archiveItems).toEqual([]);
  });

  test("a failed batch unarchive throws so the gallery does not show the items twice", async () => {
    await seed("a");
    await archive().archiveItemsBatch([project("a")]);
    failOn("UPDATE thumbnails SET archivedAt = NULL");
    await expect(archive().unarchiveItemsBatch(["a"])).rejects.toThrow(
      "database is locked"
    );
  });
});

describe("archive folders", () => {
  test("folders are created in order and load sorted", async () => {
    setSystemTime(new Date(T0));
    await getDb();
    const first = await archive().createArchiveFolder("Clients", "#f00");
    const second = await archive().createArchiveFolder("Personal");
    expect([first.sortOrder, second.sortOrder]).toEqual([0, 1]);
    expect(rows("SELECT name, sortOrder, color FROM archive_folders")).toEqual([
      { name: "Clients", sortOrder: 0, color: "#f00" },
      { name: "Personal", sortOrder: 1, color: null },
    ]);
    useArchiveStore.setState({ archiveFolders: [] });
    await archive().loadFromDb();
    expect(archive().archiveFolders.map((f) => f.name)).toEqual([
      "Clients",
      "Personal",
    ]);
  });

  test("a folder that cannot be saved is taken back out", async () => {
    await getDb();
    failOn("INSERT INTO archive_folders");
    await archive().createArchiveFolder("Lost");
    expect(archive().archiveFolders).toEqual([]);
  });

  test("rename and colour changes are saved", async () => {
    await getDb();
    const folder = await archive().createArchiveFolder("Old");
    await archive().renameArchiveFolder(folder.id, "New");
    await archive().updateArchiveFolderColor(folder.id, "#0f0");
    expect(rows("SELECT name, color FROM archive_folders")).toEqual([
      { name: "New", color: "#0f0" },
    ]);
    expect(archive().archiveFolders[0]).toMatchObject({
      name: "New",
      color: "#0f0",
    });
  });

  test("moving items into a folder and deleting the folder", async () => {
    await seed("a", "b", "c");
    const folder = await archive().createArchiveFolder("Box");
    await archive().archiveItemsBatch([
      project("a"),
      project("b"),
      project("c"),
    ]);
    await archive().moveItemsBatchToArchiveFolder(["a", "b"], folder.id);
    await archive().moveItemToArchiveFolder("c", folder.id);
    await archive().moveItemToArchiveFolder("c", null);
    expect(
      archiveColumns().map(
        (r) => (r as { archiveFolderId: string | null }).archiveFolderId
      )
    ).toEqual([folder.id, folder.id, null]);

    await archive().deleteArchiveFolder(folder.id);
    expect(rows("SELECT id FROM archive_folders")).toEqual([]);
    // The items stay archived, just outside any folder.
    expect(
      rows(
        "SELECT COUNT(*) AS n FROM thumbnails WHERE archivedAt IS NOT NULL AND archiveFolderId IS NULL"
      )
    ).toEqual([{ n: 3 }]);
    expect(
      archive().archiveItems.every((a) => a.archiveFolderId === null)
    ).toBe(true);
  });

  test("a folder whose delete fails comes back with its items", async () => {
    await seed("a");
    const folder = await archive().createArchiveFolder("Keep");
    await archive().archiveItemsBatch([project("a", folder.id)]);
    failOn("DELETE FROM archive_folders");
    await archive().deleteArchiveFolder(folder.id);
    expect(archive().archiveFolders.map((f) => f.id)).toEqual([folder.id]);
    expect(archive().archiveItems[0]?.archiveFolderId).toBe(folder.id);
    expect(rows("SELECT archiveFolderId FROM thumbnails")).toEqual([
      { archiveFolderId: folder.id },
    ]);
  });

  test("items of a folder that is gone load outside any folder", async () => {
    await seed("a");
    const folder = await archive().createArchiveFolder("Box");
    await archive().archiveItemsBatch([project("a", folder.id)]);
    failOn("UPDATE thumbnails SET archiveFolderId");
    await archive().deleteArchiveFolder(folder.id);
    expect(archive().archiveFolders).toEqual([]);
    await archive().loadFromDb();
    expect(archive().archiveItems[0]?.archiveFolderId).toBeNull();
  });
});

describe("previews", () => {
  test("an archived project's preview comes from its thumbnail folder", async () => {
    fake.writeText(`${APP_DATA_DIR}/thumbnails/a/preview.webp`, "pv");
    expect(await archive().loadPreviewForId("a")).toBe(
      `data:image/webp;base64,${btoa("pv")}`
    );
  });
});
