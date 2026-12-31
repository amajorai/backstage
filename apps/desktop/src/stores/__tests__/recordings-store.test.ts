import {
  afterEach,
  describe,
  expect,
  setSystemTime,
  spyOn,
  test,
} from "bun:test";
import type { RecordingResult } from "@/studio/lib/native";
import type { StudioProject } from "@/studio/types";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";

const fake = await installFakeTauri();
const { closeDb } = await import("@/lib/db");
const { useRecordingsStore } = await import("@/stores/use-recordings-store");
const { buildImportedProject } = await import("@/studio/lib/import-video");
const { registerOpenEditor } = await import("@/studio/lib/open-editors");
const poster = await import("@/studio/lib/poster");
const storage = await import("@/studio/lib/project-storage");
const { loadProject, saveProject } = storage;

const ROOT = `${APP_DATA_DIR}/recordings`;
const T0 = Date.UTC(2026, 10, 1);
const blank = useRecordingsStore.getState();
const recordings = () => useRecordingsStore.getState();
const rows = () =>
  fake
    .sqlite("sqlite:gallery.db")
    .query("SELECT id, name, deletedAt, posterPath FROM recordings ORDER BY id")
    .all();

afterEach(async () => {
  useRecordingsStore.setState(blank, true);
  await closeDb();
  fake.reset();
  setSystemTime();
});

const result = (id: string): RecordingResult => ({
  projectId: id,
  projectDir: `${ROOT}/${id}`,
  display: {
    path: "display.mp4",
    width: 1920,
    height: 1080,
    fps: 30,
    durationMs: 4000,
    offsetMs: 0,
  },
  capture: {
    mode: "screen",
    rect: { x: 0, y: 0, width: 1920, height: 1080 },
    scaleFactor: 1,
  },
});

const project = (id: string, name: string, dayOffset = 0): StudioProject =>
  buildImportedProject(result(id), name, new Date(T0 + dayOffset * 86_400_000));

/** Writes a project folder the way the recorder leaves it. */
const writeProject = async (value: StudioProject) => {
  fake.writeText(`${ROOT}/${value.id}/display.mp4`, "video");
  await saveProject(`${ROOT}/${value.id}`, value);
};

const projectOnDisk = (id: string): StudioProject =>
  JSON.parse(fake.readText(`${ROOT}/${id}/project.json`));

describe("load", () => {
  test("finds project folders the table does not know and indexes them", async () => {
    await writeProject(project("a", "Older", 0));
    await writeProject(project("b", "Newer", 1));
    fake.writeText(`${ROOT}/half-done/display.mp4`, "no project.json yet");
    fake.writeText(`${ROOT}/broken/project.json`, "{ not json");

    await recordings().load();

    expect(recordings().items.map((i) => i.name)).toEqual(["Newer", "Older"]);
    expect(recordings().isLoaded).toBe(true);
    expect(rows()).toEqual([
      { id: "a", name: "Older", deletedAt: null, posterPath: null },
      { id: "b", name: "Newer", deletedAt: null, posterPath: null },
    ]);
  });

  test("a project renamed on disk updates its row but keeps the trash state", async () => {
    await writeProject(project("a", "First name"));
    await recordings().load();
    fake
      .sqlite("sqlite:gallery.db")
      .query("UPDATE recordings SET deletedAt = 5 WHERE id = 'a'")
      .run();
    await writeProject(project("a", "Second name"));

    useRecordingsStore.setState(blank, true);
    await recordings().load();

    expect(recordings().items).toEqual([
      expect.objectContaining({ name: "Second name", deletedAt: 5 }),
    ]);
    expect(recordings().isActive("a")).toBe(false);
    expect(rows()).toEqual([
      { id: "a", name: "Second name", deletedAt: 5, posterPath: null },
    ]);
  });

  test("a row whose folder is gone stays listed", async () => {
    await writeProject(project("a", "On a removed drive"));
    await recordings().load();
    fake.files.delete(`${ROOT}/a/project.json`);

    useRecordingsStore.setState(blank, true);
    await recordings().load();

    expect(recordings().items.map((i) => i.id)).toEqual(["a"]);
  });

  test("a poster.jpg in the folder becomes the tile's poster", async () => {
    await writeProject(project("a", "With poster"));
    fake.writeText(`${ROOT}/a/poster.jpg`, "jpeg");

    await recordings().load();

    expect(recordings().items[0]?.posterPath).toBe("poster.jpg");
    expect(rows()).toEqual([
      expect.objectContaining({ id: "a", posterPath: "poster.jpg" }),
    ]);
  });

  test("no recordings folder yet gives an empty, loaded library", async () => {
    await recordings().load();
    expect(recordings().items).toEqual([]);
    expect(recordings().isLoaded).toBe(true);
    expect(recordings().dbError).toBeNull();
  });

  test("an unreadable table still lists the folder and reports the error", async () => {
    await writeProject(project("a", "Found"));
    fake.sqlFault = (query) => {
      if (query.startsWith("SELECT id, name, projectDir")) {
        throw new Error("database is locked");
      }
    };
    await recordings().load();
    expect(recordings().items.map((i) => i.name)).toEqual(["Found"]);
    expect(recordings().dbError).toContain("database is locked");
  });
});

describe("addProject", () => {
  test("lists and saves the project; without a picture it has no poster", async () => {
    const value = project("a", "Fresh");
    await writeProject(value);

    const item = await recordings().addProject(`${ROOT}/a`, value);

    expect(item).toMatchObject({ id: "a", name: "Fresh", posterPath: null });
    expect(recordings().isActive("a")).toBe(true);
    expect(rows()).toEqual([
      { id: "a", name: "Fresh", deletedAt: null, posterPath: null },
    ]);
  });

  test("adding the same project again replaces its entry", async () => {
    const value = project("a", "Fresh");
    await recordings().addProject(`${ROOT}/a`, value);
    await recordings().addProject(`${ROOT}/a`, { ...value, name: "Again" });
    expect(recordings().items.map((i) => i.name)).toEqual(["Again"]);
    expect(rows()).toEqual([
      { id: "a", name: "Again", deletedAt: null, posterPath: null },
    ]);
  });

  test("a failed row write keeps the project listed and reports the error", async () => {
    fake.sqlFault = (query) => {
      if (query.includes("INTO recordings")) {
        throw new Error("disk full");
      }
    };
    const item = await recordings().addProject(
      `${ROOT}/a`,
      project("a", "Unsaved")
    );
    expect(item.id).toBe("a");
    expect(recordings().isActive("a")).toBe(true);
    expect(recordings().dbError).toContain("disk full");
  });
});

describe("a change while the poster is made", () => {
  /** Adds project "a"; `change` runs before its poster is ready. */
  const addWhile = async (change: () => Promise<void>) => {
    const value = project("a", "Fresh");
    await writeProject(value);
    const spy = spyOn(poster, "savePoster").mockImplementation(async () => {
      await change();
      return "poster.jpg";
    });
    try {
      return await recordings().addProject(`${ROOT}/a`, value);
    } finally {
      spy.mockRestore();
    }
  };

  test("a new name stays", async () => {
    const item = await addWhile(() => recordings().rename("a", "Renamed"));
    expect(item).toMatchObject({ name: "Renamed", posterPath: "poster.jpg" });
    expect(recordings().items).toEqual([item]);
    expect(rows()).toEqual([
      { id: "a", name: "Renamed", deletedAt: null, posterPath: "poster.jpg" },
    ]);
  });

  test("a deleted recording does not come back", async () => {
    await addWhile(() => recordings().deleteForever("a"));
    expect(recordings().items).toEqual([]);
    expect(rows()).toEqual([]);
  });
});

describe("noteRenamed", () => {
  test("the editor's rename only updates the index", async () => {
    setSystemTime(new Date(T0 + 2000));
    await writeProject(project("a", "Old"));
    await recordings().load();

    await recordings().noteRenamed("a", "Edited");
    await recordings().noteRenamed("missing", "Nothing");

    expect(projectOnDisk("a").name).toBe("Old");
    expect(recordings().items).toEqual([
      expect.objectContaining({
        id: "a",
        name: "Edited",
        updatedAt: T0 + 2000,
      }),
    ]);
    expect(rows()).toEqual([
      expect.objectContaining({ id: "a", name: "Edited" }),
    ]);
  });
});

describe("rename", () => {
  test("writes the new name into project.json and the row", async () => {
    setSystemTime(new Date(T0 + 1000));
    await writeProject(project("a", "Old"));
    await recordings().load();

    await recordings().rename("a", "  New  ");

    expect(projectOnDisk("a").name).toBe("New");
    expect(recordings().items[0]).toMatchObject({
      name: "New",
      updatedAt: T0 + 1000,
    });
    expect(rows()).toEqual([
      { id: "a", name: "New", deletedAt: null, posterPath: null },
    ]);
  });

  test("a blank or unchanged name changes nothing", async () => {
    await writeProject(project("a", "Same"));
    await recordings().load();
    const before = fake.readText(`${ROOT}/a/project.json`);

    await recordings().rename("a", "   ");
    await recordings().rename("a", "Same");
    await recordings().rename("missing", "Name");

    expect(fake.readText(`${ROOT}/a/project.json`)).toBe(before);
    expect(recordings().items.map((i) => i.name)).toEqual(["Same"]);
  });

  test("an open editor gets the rename instead of the file", async () => {
    await writeProject(project("a", "Old"));
    await recordings().load();
    const renamed: string[] = [];
    const editor = {
      getState: () => ({ rename: (name: string) => renamed.push(name) }),
    };
    const unregister = registerOpenEditor("a", editor as never);

    await recordings().rename("a", "From gallery");
    unregister();

    expect(renamed).toEqual(["From gallery"]);
    expect(projectOnDisk("a").name).toBe("Old");
    expect(recordings().items[0]?.name).toBe("From gallery");
  });
});

describe("refreshProject", () => {
  test("picks up what the editor saved", async () => {
    await writeProject(project("a", "Before"));
    await recordings().load();
    await writeProject(project("a", "After"));

    await recordings().refreshProject("a");

    expect(recordings().items[0]?.name).toBe("After");
    expect(rows()).toEqual([
      expect.objectContaining({ id: "a", name: "After" }),
    ]);
  });

  test("an unknown id or an unreadable project leaves the entry alone", async () => {
    await writeProject(project("a", "Kept"));
    await recordings().load();
    fake.writeText(`${ROOT}/a/project.json`, "{ half written");

    await recordings().refreshProject("a");
    await recordings().refreshProject("missing");

    expect(recordings().items.map((i) => i.name)).toEqual(["Kept"]);
  });
});

describe("a change while a project is read again", () => {
  /** Refreshes project "a"; `change` runs after its file was read. */
  const refreshWhile = async (change: () => Promise<void>) => {
    await writeProject(project("a", "Before"));
    await recordings().load();
    await writeProject(project("a", "From the editor"));
    let changed = false;
    const spy = spyOn(storage, "loadProject").mockImplementation(
      async (projectDir) => {
        const value = await loadProject(projectDir);
        if (!changed) {
          changed = true;
          await change();
        }
        return value;
      }
    );
    try {
      await recordings().refreshProject("a");
    } finally {
      spy.mockRestore();
    }
  };

  test("a new name stays", async () => {
    await refreshWhile(() => recordings().rename("a", "Renamed"));
    expect(recordings().items.map((i) => i.name)).toEqual(["Renamed"]);
    expect(rows()).toEqual([
      expect.objectContaining({ id: "a", name: "Renamed" }),
    ]);
  });

  test("a deleted recording does not come back", async () => {
    await refreshWhile(() => recordings().deleteForever("a"));
    expect(recordings().items).toEqual([]);
    expect(rows()).toEqual([]);
  });
});

describe("deleteForever", () => {
  test("removes the folder and the row", async () => {
    await writeProject(project("a", "Gone"));
    await writeProject(project("b", "Kept"));
    await recordings().load();

    await recordings().deleteForever("a");

    expect(fake.dirs.has(`${ROOT}/a`)).toBe(false);
    expect(fake.files.has(`${ROOT}/b/display.mp4`)).toBe(true);
    expect(recordings().items.map((i) => i.id)).toEqual(["b"]);
    expect(rows()).toEqual([expect.objectContaining({ id: "b" })]);
  });

  test("never deletes a folder outside the recordings folder", async () => {
    await recordings().addProject("/home/user/Documents", project("x", "X"));
    fake.writeText("/home/user/Documents/thesis.docx", "precious");

    await expect(recordings().deleteForever("x")).rejects.toThrow(
      "not in the recordings folder"
    );

    expect(fake.readText("/home/user/Documents/thesis.docx")).toBe("precious");
    expect(recordings().items.map((i) => i.id)).toEqual(["x"]);
  });

  test("a folder already gone still drops the row", async () => {
    await writeProject(project("a", "Gone"));
    await recordings().load();
    fake.files.delete(`${ROOT}/a/project.json`);
    fake.files.delete(`${ROOT}/a/display.mp4`);
    fake.dirs.delete(`${ROOT}/a`);

    await recordings().deleteForever("a");

    expect(recordings().items).toEqual([]);
    expect(rows()).toEqual([]);
  });
});
