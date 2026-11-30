import {
  afterAll,
  beforeEach,
  describe,
  expect,
  mock,
  setSystemTime,
  test,
} from "bun:test";
import { posix } from "node:path";

// An in-memory disk behind the Tauri path and fs plugins. bun applies module
// mocks to the whole run, so the real exports stay in place and the fakes
// hand over to the real functions once this file is done.

const disk = new Map<string, string>();
const operations: string[] = [];
let active = true;
let failRename = false;

const realPath = await import("@tauri-apps/api/path");
const realFs = await import("@tauri-apps/plugin-fs");
const realCore = await import("@tauri-apps/api/core");
const real = {
  join: realPath.join,
  isAbsolute: realPath.isAbsolute,
  exists: realFs.exists,
  readTextFile: realFs.readTextFile,
  writeTextFile: realFs.writeTextFile,
  rename: realFs.rename,
  convertFileSrc: realCore.convertFileSrc,
};

const WINDOWS_ABSOLUTE = /^[A-Za-z]:[\\/]/;
const isAbsoluteFake = (path: string): boolean =>
  path.startsWith("/") || WINDOWS_ABSOLUTE.test(path);

mock.module("@tauri-apps/api/path", () => ({
  ...realPath,
  join: (...parts: string[]) =>
    active ? Promise.resolve(posix.join(...parts)) : real.join(...parts),
  isAbsolute: (path: string) =>
    active ? Promise.resolve(isAbsoluteFake(path)) : real.isAbsolute(path),
}));
mock.module("@tauri-apps/plugin-fs", () => ({
  ...realFs,
  exists: (path: string) => {
    if (!active) {
      return real.exists(path);
    }
    operations.push(`exists ${path}`);
    return Promise.resolve(disk.has(path));
  },
  readTextFile: (path: string) => {
    if (!active) {
      return real.readTextFile(path);
    }
    operations.push(`read ${path}`);
    const text = disk.get(path);
    return text === undefined
      ? Promise.reject(new Error(`ENOENT ${path}`))
      : Promise.resolve(text);
  },
  writeTextFile: (path: string, text: string) => {
    if (!active) {
      return real.writeTextFile(path, text);
    }
    operations.push(`write ${path}`);
    disk.set(path, text);
    return Promise.resolve();
  },
  rename: (from: string, to: string) => {
    if (!active) {
      return real.rename(from, to);
    }
    operations.push(`rename ${from} -> ${to}`);
    if (failRename) {
      return Promise.reject(new Error("disk full"));
    }
    const text = disk.get(from);
    if (text === undefined) {
      return Promise.reject(new Error(`ENOENT ${from}`));
    }
    disk.delete(from);
    disk.set(to, text);
    return Promise.resolve();
  },
}));
mock.module("@tauri-apps/api/core", () => ({
  ...realCore,
  convertFileSrc: (path: string, protocol?: string) =>
    active ? `asset://localhost/${path}` : real.convertFileSrc(path, protocol),
}));

const storage = await import("@/studio/lib/project-storage");
const types = await import("@/studio/types");

afterAll(() => {
  active = false;
  setSystemTime();
});

const DIR = "/rec/p1";
const PROJECT_PATH = `${DIR}/project.json`;

const project = () => ({
  schemaVersion: types.STUDIO_PROJECT_SCHEMA_VERSION,
  id: "p1",
  name: "Demo",
  createdAt: "2026-11-01T10:00:00.000Z",
  updatedAt: "2026-11-01T10:00:00.000Z",
  kind: "recording" as const,
  sources: {
    display: {
      path: "display.mp4",
      width: 1920,
      height: 1080,
      fps: 60,
      durationMs: 9000,
      offsetMs: 0,
    },
    cursorPath: "cursor.json",
  },
  edit: types.createDefaultEdit(9000),
});

beforeEach(() => {
  disk.clear();
  operations.length = 0;
  setSystemTime(new Date("2026-11-29T12:00:00.000Z"));
});

describe("projectPath", () => {
  test("a file name is joined to the project folder", async () => {
    expect(await storage.projectPath(DIR, "camera.mp4")).toBe(
      "/rec/p1/camera.mp4"
    );
  });

  test("an absolute path passes through unchanged", async () => {
    expect(await storage.projectPath(DIR, "/videos/bg.png")).toBe(
      "/videos/bg.png"
    );
    expect(await storage.projectPath(DIR, "D:\\media\\bg.png")).toBe(
      "D:\\media\\bg.png"
    );
  });
});

describe("loadProject", () => {
  test("a missing project file throws ProjectFileMissingError with the path", async () => {
    let caught: unknown;
    try {
      await storage.loadProject(DIR);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(storage.ProjectFileMissingError);
    expect((caught as { path: string }).path).toBe(PROJECT_PATH);
  });

  test("damaged JSON gives a readable error, not a SyntaxError", async () => {
    disk.set(PROJECT_PATH, '{"schemaVersion": 1, "edit": ');
    await expect(storage.loadProject(DIR)).rejects.toThrow(
      "The project file is damaged"
    );
  });

  test("a stored project is read through the migration", async () => {
    const stored = project() as Record<string, unknown>;
    stored.edit = { cursor: { size: 3 } };
    stored.futureField = "kept";
    disk.set(PROJECT_PATH, JSON.stringify(stored));
    const loaded = await storage.loadProject(DIR);
    expect(loaded.edit.cursor.size).toBe(3);
    expect(loaded.edit.cursor.style).toBe("arrow");
    expect(loaded.edit.clips[0].sourceEnd).toBe(9000);
    expect((loaded as unknown as { futureField: string }).futureField).toBe(
      "kept"
    );
  });

  test("a project from a newer version is refused", async () => {
    disk.set(PROJECT_PATH, JSON.stringify({ ...project(), schemaVersion: 99 }));
    await expect(storage.loadProject(DIR)).rejects.toBeInstanceOf(
      types.UnsupportedSchemaError
    );
  });
});

describe("saveProject", () => {
  test("writes a temporary file and renames it over the project", async () => {
    await storage.saveProject(DIR, project());
    expect(operations).toEqual([
      `write ${PROJECT_PATH}.tmp`,
      `rename ${PROJECT_PATH}.tmp -> ${PROJECT_PATH}`,
    ]);
    expect(disk.has(`${PROJECT_PATH}.tmp`)).toBe(false);
  });

  test("returns what it wrote: current schema and a fresh updatedAt", async () => {
    const written = await storage.saveProject(DIR, {
      ...project(),
      schemaVersion: 0,
    });
    expect(written.schemaVersion).toBe(types.STUDIO_PROJECT_SCHEMA_VERSION);
    expect(written.updatedAt).toBe("2026-11-29T12:00:00.000Z");
    expect(written.createdAt).toBe("2026-11-01T10:00:00.000Z");
    expect(JSON.parse(disk.get(PROJECT_PATH) ?? "null")).toEqual(written);
  });

  test("a saved project loads back equal", async () => {
    const edit = types.createDefaultEdit(9000);
    edit.cursor.size = 2.5;
    edit.zooms = [
      {
        id: "z1",
        start: 1000,
        end: 2000,
        scale: 2,
        focus: { mode: "fixed", x: 0.2, y: 0.8 },
        origin: "manual",
      },
    ];
    const written = await storage.saveProject(DIR, { ...project(), edit });
    expect(await storage.loadProject(DIR)).toEqual(written);
  });

  test("a failed rename leaves the previous project untouched", async () => {
    disk.set(PROJECT_PATH, JSON.stringify({ ...project(), name: "Old" }));
    failRename = true;
    try {
      await expect(
        storage.saveProject(DIR, { ...project(), name: "New" })
      ).rejects.toThrow("disk full");
    } finally {
      failRename = false;
    }
    expect(JSON.parse(disk.get(PROJECT_PATH) ?? "{}").name).toBe("Old");
  });
});

describe("loadCursorTrack", () => {
  test("null when the project has no cursor file", async () => {
    const withoutCursor = project();
    withoutCursor.sources.cursorPath = undefined as unknown as string;
    expect(await storage.loadCursorTrack(DIR, withoutCursor)).toBeNull();
    expect(operations).toEqual([]);
  });

  test("null when the cursor file is gone", async () => {
    expect(await storage.loadCursorTrack(DIR, project())).toBeNull();
  });

  test("reads and migrates the cursor file", async () => {
    disk.set(
      `${DIR}/cursor.json`,
      JSON.stringify({ schemaVersion: 1, moves: [[0, 0.5, 0.5]] })
    );
    expect(await storage.loadCursorTrack(DIR, project())).toEqual({
      schemaVersion: 1,
      moves: [[0, 0.5, 0.5]],
      clicks: [],
    });
  });

  test("a newer cursor file is refused", async () => {
    disk.set(`${DIR}/cursor.json`, JSON.stringify({ schemaVersion: 9 }));
    await expect(
      storage.loadCursorTrack(DIR, project())
    ).rejects.toBeInstanceOf(types.UnsupportedSchemaError);
  });
});

describe("media helpers", () => {
  test("mediaExists checks the file inside the project folder", async () => {
    disk.set(`${DIR}/display.mp4`, "");
    expect(await storage.mediaExists(DIR, "display.mp4")).toBe(true);
    expect(await storage.mediaExists(DIR, "camera.mp4")).toBe(false);
  });

  test("mediaUrl converts the resolved path to an asset URL", async () => {
    expect(await storage.mediaUrl(DIR, "display.mp4")).toBe(
      "asset://localhost//rec/p1/display.mp4"
    );
    expect(await storage.mediaUrl(DIR, "/abs/bg.png")).toBe(
      "asset://localhost//abs/bg.png"
    );
  });
});
