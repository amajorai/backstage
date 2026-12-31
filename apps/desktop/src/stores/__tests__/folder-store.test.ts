import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { until } from "@/test-support/until";

// The gallery store loads the settings, which read the colour scheme. Without
// this the file only passes after one that has the browser fakes.
installFakeBrowser();
const fake = await installFakeTauri();
const { closeDb, getDb } = await import("@/lib/db");
const { useFolderStore } = await import("@/stores/use-folder-store");
const { useGalleryStore } = await import("@/stores/use-gallery-store");
await until(() => useFolderStore.getState().isLoaded, "folders start up");
await until(() => useGalleryStore.getState().isLoaded, "gallery starts up");

const blank = useFolderStore.getState();
const folders = () => useFolderStore.getState();
const rows = (query: string) =>
  fake.sqlite("sqlite:gallery.db").query(query).all();
const T0 = Date.UTC(2026, 4, 1);

/** Empty store, database and disk, so no test sees what another left. */
const resetAll = async () => {
  useFolderStore.setState({ ...blank, folders: [] }, true);
  await closeDb();
  fake.reset();
  setSystemTime();
};
await resetAll();
afterEach(resetAll);

const failOn = (prefix: string) => {
  fake.sqlFault = (query) => {
    if (query.startsWith(prefix)) {
      throw new Error("database is locked");
    }
  };
};
const reload = async () => {
  useFolderStore.setState({ folders: [], isLoaded: false });
  await folders().loadFolders();
  return folders().folders;
};

describe("folders", () => {
  test("created folders are saved in order and load back the same", async () => {
    setSystemTime(new Date(T0));
    await getDb();
    const a = await folders().createFolder("Clients", "#ef4444");
    const b = await folders().createFolder("Drafts");
    expect(await reload()).toEqual([
      { ...a, sortOrder: 0 },
      { ...b, sortOrder: 1 },
    ]);
    expect(a).toMatchObject({
      name: "Clients",
      color: "#ef4444",
      isCharacterSet: false,
      createdAt: T0,
    });
  });

  test("a folder that cannot be saved does not stay in the list", async () => {
    await getDb();
    failOn("INSERT INTO folders");
    await folders().createFolder("Lost");
    expect(folders().folders).toEqual([]);
  });

  test("rename, colour and character set changes are saved", async () => {
    await getDb();
    const f = await folders().createFolder("Old");
    await folders().renameFolder(f.id, "New");
    await folders().updateFolderColor(f.id, "#3b82f6");
    await folders().toggleCharacterSet(f.id, true);
    expect(rows("SELECT name, color, isCharacterSet FROM folders")).toEqual([
      { name: "New", color: "#3b82f6", isCharacterSet: 1 },
    ]);
    const [loaded] = await reload();
    expect(loaded).toMatchObject({
      name: "New",
      color: "#3b82f6",
      isCharacterSet: true,
    });
    await folders().toggleCharacterSet(f.id, false);
    expect((await reload())[0]?.isCharacterSet).toBe(false);
  });

  test("reordering saves the new order", async () => {
    await getDb();
    const a = await folders().createFolder("A");
    const b = await folders().createFolder("B");
    const c = await folders().createFolder("C");
    await folders().reorderFolders([c.id, a.id, b.id]);
    expect(folders().folders.map((f) => f.name)).toEqual(["C", "A", "B"]);
    expect((await reload()).map((f) => [f.name, f.sortOrder])).toEqual([
      ["C", 0],
      ["A", 1],
      ["B", 2],
    ]);
  });

  test("a reorder that cannot be saved goes back to the old order", async () => {
    await getDb();
    const a = await folders().createFolder("A");
    const b = await folders().createFolder("B");
    failOn("UPDATE folders SET sortOrder");
    await folders().reorderFolders([b.id, a.id]);
    expect(folders().folders.map((f) => f.name)).toEqual(["A", "B"]);
  });

  test("deleting a folder moves its projects out of it and keeps them", async () => {
    const db = await getDb();
    const f = await folders().createFolder("Box");
    const other = await folders().createFolder("Other");
    await db.execute(
      "INSERT INTO thumbnails (id, name, createdAt, folderId) VALUES ('p1', 'P1', 1, $1), ('p2', 'P2', 1, $2)",
      [f.id, other.id]
    );
    await folders().deleteFolder(f.id);
    expect(rows("SELECT id, folderId FROM thumbnails ORDER BY id")).toEqual([
      { id: "p1", folderId: null },
      { id: "p2", folderId: other.id },
    ]);
    expect((await reload()).map((x) => x.name)).toEqual(["Other"]);
  });

  // Regression: its projects were taken out of it before the delete failed.
  test("a folder whose delete fails comes back with its projects", async () => {
    const db = await getDb();
    const f = await folders().createFolder("Keep");
    await db.execute(
      "INSERT INTO thumbnails (id, name, createdAt, folderId) VALUES ('p1', 'P1', 1, $1)",
      [f.id]
    );
    failOn("DELETE FROM folders");
    await folders().deleteFolder(f.id);
    expect(folders().folders.map((x) => x.id)).toEqual([f.id]);
    expect(rows("SELECT folderId FROM thumbnails")).toEqual([
      { folderId: f.id },
    ]);
  });

  test("projects of a folder that is gone load without a folder", async () => {
    const db = await getDb();
    const f = await folders().createFolder("Box");
    await db.execute(
      "INSERT INTO thumbnails (id, name, createdAt, folderId) VALUES ('p1', 'P1', 1, $1)",
      [f.id]
    );
    failOn("UPDATE thumbnails SET folderId = NULL");
    await folders().deleteFolder(f.id);
    expect(folders().folders).toEqual([]);
    await useGalleryStore.getState().loadFromDb();
    const { thumbnails } = useGalleryStore.getState();
    expect(thumbnails.map((x) => x.folderId)).toEqual([null]);
  });

  test("folders that cannot be read still count as loaded", async () => {
    useFolderStore.setState({ isLoaded: false });
    failOn("SELECT");
    await folders().loadFolders();
    expect(folders().isLoaded).toBe(true);
  });
});
