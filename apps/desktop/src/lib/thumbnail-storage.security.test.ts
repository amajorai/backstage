import { afterAll, expect, mock, test } from "bun:test";
import { posix } from "node:path";

// The fixture paths are POSIX style, so join them the same way on every OS.
const nodeJoin = posix.join;

const operations: { name: string; path: string; target?: string }[] = [];
const files = new Map<string, Uint8Array>();
// bun applies module mocks to the whole test run, so keep the real exports
// that other modules import and replace only what this test needs.
const realPath = await import("@tauri-apps/api/path");
const realFs = await import("@tauri-apps/plugin-fs");
// Copies: bun changes the imported namespaces in place when it mocks them.
const earlierPath = { ...realPath };
const earlierFs = { ...realFs };
mock.module("@tauri-apps/api/path", () => ({
  ...realPath,
  appDataDir: () => Promise.resolve("/fixture/app"),
  join: (...parts: string[]) => Promise.resolve(nodeJoin(...parts)),
}));
mock.module("@tauri-apps/plugin-fs", () => ({
  ...realFs,
  exists: (path: string) => {
    operations.push({ name: "exists", path });
    return Promise.resolve(true);
  },
  readFile: (path: string) => {
    operations.push({ name: "read", path });
    return Promise.resolve(files.get(path) ?? new Uint8Array());
  },
  writeFile: (path: string, data: Uint8Array) => {
    operations.push({ name: "write", path });
    files.set(path, data);
  },
  remove: (path: string) => {
    operations.push({ name: "remove", path });
  },
  rename: (path: string, target: string) => {
    operations.push({ name: "rename", path, target });
    const file = files.get(path);
    if (file) {
      files.delete(path);
      files.set(target, file);
    }
  },
}));
// Same rule for our own modules: keep the real pure helpers (data URL
// conversion, schema migration) so later test files that import them are not
// handed a fake, and replace only the parts that touch the disk or console.
const realFsUtils = await import("@/lib/fs-utils");
const earlierFsUtils = { ...realFsUtils };
const realLogger = await import("@/lib/logger");
mock.module("@/lib/fs-utils", () => ({
  ...realFsUtils,
  ensureDir: (path: string) => {
    operations.push({ name: "mkdir", path });
  },
}));
mock.module("@/lib/logger", () => ({
  ...realLogger,
  logger: {
    ...realLogger.logger,
    error: () => undefined,
    warn: () => undefined,
    info: () => undefined,
  },
}));
const storage = await import("./thumbnail-storage");

// The files after this one get back what they would have had without it. The
// logger stays quiet: the real one passes its lines to Rust.
afterAll(() => {
  mock.module("@tauri-apps/api/path", () => earlierPath);
  mock.module("@tauri-apps/plugin-fs", () => earlierFs);
  mock.module("@/lib/fs-utils", () => earlierFsUtils);
});

test("traversal and absolute identifiers never reach thumbnail or trash filesystem operations", async () => {
  for (const id of [
    "../secure_storage",
    "/tmp/escape",
    "..\\secure_storage",
    "a/b",
    "C:escape",
    "%2e%2e",
    "",
    "x".repeat(201),
  ]) {
    operations.length = 0;
    await expect(storage.saveLayerData(id, [])).rejects.toThrow(
      "Invalid thumbnail identifier"
    );
    await storage.loadLayerData(id);
    await storage.loadPreview(id);
    await storage.loadFullImage(id);
    await storage.deleteThumbnailFiles(id);
    for (const refused of [
      storage.moveFilesToTrash,
      storage.restoreFilesFromTrash,
      storage.deleteFromTrash,
    ]) {
      await expect(refused(id)).rejects.toThrow("Invalid thumbnail identifier");
    }
    await storage.loadTrashPreview(id);
    expect(operations).toHaveLength(0);
  }
});
test("ordinary generated identifiers retain layer persistence and trash moves", async () => {
  operations.length = 0;
  const id = "9f024f44-29ad-4da0-817c-508aa8a23432";
  await storage.saveLayerData(id, [{ type: "text", value: "Title" }]);
  expect(await storage.loadLayerData(id)).toEqual([
    { type: "text", value: "Title" },
  ]);
  // The save has a rename of its own, inside the project's folder
  operations.length = 0;
  await storage.moveFilesToTrash(id);
  await storage.restoreFilesFromTrash(id);
  expect(operations.filter((operation) => operation.name === "rename")).toEqual(
    [
      {
        name: "rename",
        path: `/fixture/app/thumbnails/${id}`,
        target: `/fixture/app/trash/${id}`,
      },
      {
        name: "rename",
        path: `/fixture/app/trash/${id}`,
        target: `/fixture/app/thumbnails/${id}`,
      },
    ]
  );
});
