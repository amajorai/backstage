import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import type { Page } from "@/stores/use-editor-store";
import { installFakeBrowser, sourceImage } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";

// Which recovery copy is offered when a project opens: only one that is newer
// than the last save of the project itself. A new name or folder is no save.

const browser = installFakeBrowser();
const fake = await installFakeTauri();
const { closeDb } = await import("@/lib/db");
const { findUnsavedWork } = await import("@/lib/find-unsaved-work");
const { saveRecovery } = await import("@/lib/revision-storage");
const { startGallery, useGalleryStore } = await import(
  "@/stores/use-gallery-store"
);
// The first import starts to load the gallery: let that end first
await startGallery();

const T0 = Date.UTC(2026, 11, 30, 12);
const initial = useGalleryStore.getState();
const gallery = () => useGalleryStore.getState();
const at = (ms: number) => setSystemTime(new Date(T0 + ms));
const folderOf = (id: string) => `${APP_DATA_DIR}/thumbnails/${id}`;

const page = (id: string): Page => ({ id, layers: [] });
const work = (id: string) => ({
  canvasHeight: 1350,
  canvasWidth: 1080,
  pages: [page(id)],
});

/** Saves the project as the editor does; without an id, a new one. */
const save = (id: string | null = null) =>
  gallery().saveProject(id, "Poster", sourceImage(10, 10), [], 1280, 720, {
    pages: [page("saved")],
  });

/** What the editor finds when the project opens after a restart. */
const offered = async (id: string) => {
  await gallery().loadFromDb();
  const project = gallery().thumbnails.find((t) => t.id === id);
  if (!project) {
    throw new Error(`no project ${id}`);
  }
  return findUnsavedWork(project);
};

/** Turns the saved project into the one 2.0.24 wrote: no time inside. */
const asSavedBefore = (id: string) => {
  const path = `${folderOf(id)}/layers.json`;
  const time = fake.fileTimes.get(path) as number;
  const { savedAt: _, ...file } = JSON.parse(fake.readText(path));
  fake.writeText(path, JSON.stringify(file));
  fake.fileTimes.set(path, time);
};

afterEach(async () => {
  useGalleryStore.setState(initial, true);
  await closeDb();
  fake.reset();
  browser.reset();
  setSystemTime();
});

describe("a project saved by this version", () => {
  test("offers work from after the save, with its canvas size", async () => {
    at(0);
    const id = await save();
    at(1000);
    await saveRecovery(id, work("typed"));
    expect(await offered(id)).toEqual(work("typed"));
  });

  test("offers it after a new name and another folder", async () => {
    at(0);
    const id = await save();
    at(1000);
    await saveRecovery(id, work("typed"));
    at(2000);
    await gallery().updateThumbnailName(id, "New name");
    expect(await offered(id)).toEqual(work("typed"));
    at(3000);
    await gallery().setThumbnailFolder(id, "folder-1");
    expect(await offered(id)).toEqual(work("typed"));
    expect(gallery().thumbnails[0].updatedAt).toBe(T0 + 3000);
  });

  test("does not offer work from before the save, renamed or not", async () => {
    at(0);
    const id = await save();
    at(1000);
    await saveRecovery(id, work("old"));
    at(2000);
    await save(id);
    expect(await offered(id)).toBeNull();
    at(3000);
    await gallery().updateThumbnailName(id, "New name");
    expect(await offered(id)).toBeNull();
  });

  test("offers an edit made while the save was still being written", async () => {
    at(0);
    const id = await save();
    at(1000);
    fake.fsFault = (operation, path) => {
      if (operation === "writeFile" && path.includes("layers.json")) {
        at(5000);
      }
    };
    await save(id);
    fake.fsFault = null;
    at(3000);
    await saveRecovery(id, work("typed while saving"));
    expect(await offered(id)).toEqual(work("typed while saving"));
  });

  test("a restored backup keeps the answer: the time is inside the file", async () => {
    at(0);
    const id = await save();
    at(1000);
    await saveRecovery(id, work("typed"));
    fake.fileTimes.set(`${folderOf(id)}/layers.json`, T0 + 90_000);
    expect(await offered(id)).toEqual(work("typed"));
  });

  test("without a recovery copy nothing is offered and nothing is read", async () => {
    const id = await save();
    fake.fsFault = (operation, path) => {
      if (path.includes("/thumbnails/") && operation === "readFile") {
        throw new Error("not needed");
      }
    };
    expect(await findUnsavedWork({ id, updatedAt: 0 })).toBeNull();
  });
});

describe("a project last saved by 2.0.24", () => {
  test("offers its work after a new name, by the time of the file", async () => {
    at(0);
    const id = await save();
    asSavedBefore(id);
    at(1000);
    await saveRecovery(id, work("typed"));
    at(2000);
    await gallery().updateThumbnailName(id, "New name");
    expect(await offered(id)).toEqual(work("typed"));
  });

  test("does not offer an older copy, as 2.0.24 wrote it, after a new name", async () => {
    at(1000);
    const id = await save();
    asSavedBefore(id);
    fake.writeText(
      `${APP_DATA_DIR}/recovery/${id}.json`,
      JSON.stringify({ schemaVersion: 1, savedAt: T0, pages: [page("old")] })
    );
    expect(await offered(id)).toBeNull();
    at(2000);
    await gallery().updateThumbnailName(id, "New name");
    expect(await offered(id)).toBeNull();
  });

  test("a restored backup gives the files a later time and hides nothing", async () => {
    at(0);
    const id = await save();
    asSavedBefore(id);
    at(1000);
    await saveRecovery(id, work("typed"));
    fake.fileTimes.set(`${folderOf(id)}/layers.json`, T0 + 90_000);
    expect(await offered(id)).toEqual(work("typed"));
  });

  test("a damaged project still offers the work that came after it", async () => {
    at(0);
    const id = await save();
    fake.writeText(`${folderOf(id)}/layers.json`, "{");
    at(1000);
    await saveRecovery(id, work("typed"));
    at(2000);
    await gallery().updateThumbnailName(id, "New name");
    expect(await offered(id)).toEqual(work("typed"));
  });
});

describe("an image that was never saved as a project", () => {
  test("offers its work after a new name, and not what is older than the image", async () => {
    at(1000);
    const id = await gallery().addThumbnail(sourceImage(10, 10), "Photo");
    at(2000);
    await saveRecovery(id, work("typed"));
    at(3000);
    await gallery().updateThumbnailName(id, "New name");
    expect(await offered(id)).toEqual(work("typed"));
    at(0);
    await saveRecovery(id, work("old"));
    expect(await offered(id)).toBeNull();
  });
});

test("when the file has no time to give, the gallery's counts, as before", async () => {
  at(0);
  const id = await save();
  asSavedBefore(id);
  at(1000);
  await saveRecovery(id, work("typed"));
  fake.fsFault = (operation) => {
    if (operation === "stat") {
      throw new Error("fs.stat not allowed");
    }
  };
  expect(await offered(id)).toEqual(work("typed"));
  at(2000);
  await gallery().updateThumbnailName(id, "New name");
  expect(await offered(id)).toBeNull();
});
