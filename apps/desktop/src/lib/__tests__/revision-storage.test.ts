import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import type { Page } from "@/stores/use-editor-store";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";

const fake = await installFakeTauri();
const storage = await import("@/lib/revision-storage");

const RECOVERY = `${APP_DATA_DIR}/recovery`;
const REVISIONS = `${APP_DATA_DIR}/revisions`;

const page = (id: string): Page =>
  ({ id, name: `Page ${id}`, layers: [] }) as unknown as Page;

afterEach(() => {
  fake.reset();
  setSystemTime();
});

describe("recovery snapshots", () => {
  test("save then load returns the pages and the save time, in a versioned file", async () => {
    setSystemTime(new Date(Date.UTC(2026, 0, 2, 3, 4, 5)));
    await storage.saveRecovery("p1", [page("a"), page("b")]);

    const onDisk = JSON.parse(fake.readText(`${RECOVERY}/p1.json`));
    expect(onDisk.schemaVersion).toBe(1);
    expect(onDisk.savedAt).toBe(Date.UTC(2026, 0, 2, 3, 4, 5));

    expect(await storage.loadRecovery("p1")).toEqual({
      savedAt: Date.UTC(2026, 0, 2, 3, 4, 5),
      pages: [page("a"), page("b")],
    });
  });

  test("a file from before schemaVersion existed still loads", async () => {
    fake.writeText(
      `${RECOVERY}/old.json`,
      JSON.stringify({ savedAt: 77, pages: [page("x")] })
    );
    expect(await storage.loadRecovery("old")).toEqual({
      savedAt: 77,
      pages: [page("x")],
    });
  });

  test("a missing or corrupt file loads as no recovery instead of throwing", async () => {
    expect(await storage.loadRecovery("none")).toBeNull();
    fake.writeText(`${RECOVERY}/bad.json`, "{ not json");
    expect(await storage.loadRecovery("bad")).toBeNull();
  });

  test("a save that breaks off keeps the copy from before", async () => {
    await storage.saveRecovery("p1", [page("a")]);
    fake.fsFault = (operation) => {
      if (operation === "rename") {
        throw new Error("the computer went off");
      }
    };
    await storage.saveRecovery("p1", [page("b")]);
    fake.fsFault = null;
    expect((await storage.loadRecovery("p1"))?.pages).toEqual([page("a")]);
    expect([...fake.files.keys()]).toEqual([`${RECOVERY}/p1.json`]);
  });

  test("a failed save does not throw into the editor", async () => {
    fake.fsFault = (operation) => {
      if (operation === "writeFile") {
        throw new Error("disk full");
      }
    };
    await expect(storage.saveRecovery("p1", [page("a")])).resolves.toBe(
      undefined
    );
    expect(fake.files.size).toBe(0);
  });

  test("delete removes only that project's snapshot and tolerates a missing one", async () => {
    await storage.saveRecovery("p1", [page("a")]);
    await storage.saveRecovery("p2", [page("b")]);
    await storage.deleteRecovery("p1");
    await storage.deleteRecovery("never-saved");
    expect(await storage.loadRecovery("p1")).toBeNull();
    expect((await storage.loadRecovery("p2"))?.pages).toEqual([page("b")]);
  });
});

describe("revision data", () => {
  test("save then load round-trips the pages through a versioned file", async () => {
    await storage.saveRevisionData("p1", "r1", [page("a")]);
    const onDisk = JSON.parse(fake.readText(`${REVISIONS}/p1/r1.json`));
    expect(onDisk).toEqual({ schemaVersion: 1, pages: [page("a")] });
    expect(await storage.loadRevisionData("p1", "r1")).toEqual([page("a")]);
  });

  test("a version 0 file holding a bare page array still loads", async () => {
    fake.writeText(
      `${REVISIONS}/p1/legacy.json`,
      JSON.stringify([page("old")])
    );
    expect(await storage.loadRevisionData("p1", "legacy")).toEqual([
      page("old"),
    ]);
  });

  test("missing and unreadable revisions load as null", async () => {
    expect(await storage.loadRevisionData("p1", "nope")).toBeNull();
    fake.writeText(`${REVISIONS}/p1/broken.json`, "[");
    expect(await storage.loadRevisionData("p1", "broken")).toBeNull();
  });

  test("a failed save is reported to the caller, so the revision is not listed", async () => {
    fake.fsFault = (operation) => {
      if (operation === "writeFile") {
        throw new Error("disk full");
      }
    };
    await expect(
      storage.saveRevisionData("p1", "r1", [page("a")])
    ).rejects.toThrow("disk full");
  });

  test("deleting one revision, one project and everything removes exactly that", async () => {
    await storage.saveRevisionData("p1", "r1", [page("a")]);
    await storage.saveRevisionData("p1", "r2", [page("b")]);
    await storage.saveRevisionData("p2", "r1", [page("c")]);

    await storage.deleteRevisionData("p1", "r1");
    expect(await storage.loadRevisionData("p1", "r1")).toBeNull();
    expect(await storage.loadRevisionData("p1", "r2")).toEqual([page("b")]);

    await storage.deleteAllProjectRevisionData("p1");
    expect(fake.dirs.has(`${REVISIONS}/p1`)).toBe(false);
    expect(await storage.loadRevisionData("p2", "r1")).toEqual([page("c")]);

    await storage.deleteAllRevisionData();
    expect(fake.dirs.has(REVISIONS)).toBe(false);
    // Deleting again with nothing on disk is not an error.
    await storage.deleteAllRevisionData();
    await storage.deleteAllProjectRevisionData("p2");
  });
});

describe("storage size", () => {
  test("counts revisions, and per project the thumbnail, revisions and recovery", async () => {
    expect(await storage.getRevisionStorageSize()).toBe(0);

    fake.writeText(`${REVISIONS}/p1/r1.json`, "12345");
    fake.writeText(`${REVISIONS}/p2/r1.json`, "123");
    fake.writeText(`${APP_DATA_DIR}/thumbnails/p1/full.webp`, "1234567");
    fake.writeText(`${RECOVERY}/p1.json`, "12");
    fake.writeText(`${RECOVERY}/p2.json`, "9999");

    expect(await storage.getRevisionStorageSize()).toBe(8);
    expect(await storage.getProjectStorageSize("p1")).toBe(5 + 7 + 2);
    expect(await storage.getProjectStorageSize("p3")).toBe(0);
  });

  test("a path that cannot be measured is skipped, not fatal", async () => {
    fake.writeText(`${REVISIONS}/p1/r1.json`, "12345");
    fake.writeText(`${RECOVERY}/p1.json`, "12");
    fake.fsFault = (operation, path) => {
      if (operation === "size" && path.startsWith(REVISIONS)) {
        throw new Error("permission denied");
      }
    };
    expect(await storage.getProjectStorageSize("p1")).toBe(2);
    expect(await storage.getRevisionStorageSize()).toBe(0);
  });
});
