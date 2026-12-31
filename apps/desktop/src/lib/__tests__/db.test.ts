import { afterEach, describe, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { closeDb, getDb, getSqliteSchemaVersion } = await import("@/lib/db");

const DB_PATH = "sqlite:gallery.db";
const LATEST = 10;

const sqlite = () => fake.sqlite(DB_PATH);
const userVersion = () =>
  (sqlite().query("PRAGMA user_version").get() as { user_version: number })
    .user_version;
const tables = () =>
  (
    sqlite()
      .query(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"
      )
      .all() as { name: string }[]
  ).map((row) => row.name);
const columns = (table: string) =>
  (
    sqlite().query(`PRAGMA table_info(${table})`).all() as { name: string }[]
  ).map((row) => row.name);
const loads = () =>
  fake.calls.filter((call) => call.command === "plugin:sql|load").length;

afterEach(async () => {
  await closeDb();
  fake.reset();
});

const ALL_TABLES = [
  "ai_projects",
  "archive_folders",
  "folders",
  "project_revisions",
  "recordings",
  "thumbnails",
  "trash",
  "yt_collection_items",
  "yt_collections",
  "yt_favourites",
  "yt_thumbnail_history",
];

describe("getDb on a new install", () => {
  test("creates every table and index and stamps the latest schema version", async () => {
    await getDb();
    expect(tables()).toEqual(ALL_TABLES);
    expect(userVersion()).toBe(LATEST);
    expect(columns("thumbnails")).toEqual([
      "id",
      "name",
      "createdAt",
      "updatedAt",
      "canvasWidth",
      "canvasHeight",
      "folderId",
      "archivedAt",
      "archiveFolderId",
    ]);
    expect(columns("folders")).toEqual([
      "id",
      "name",
      "createdAt",
      "sortOrder",
      "isCharacterSet",
      "color",
    ]);
    const indexes = (
      sqlite()
        .query("SELECT name FROM sqlite_master WHERE type = 'index'")
        .all() as { name: string }[]
    ).map((row) => row.name);
    expect(indexes).toEqual(
      expect.arrayContaining([
        "idx_project_revisions_projectId",
        "idx_yt_collection_items_videoId",
        "idx_yt_thumbnail_history_videoId",
        "idx_recordings_deletedAt",
      ])
    );
    expect(await getSqliteSchemaVersion()).toBe(LATEST);
  });

  // Regression: the plugin runs each statement on any of its connections, so
  // one could miss the transaction and meet its lock. The setup then stopped,
  // and new pictures were in no table.
  test("never begins a transaction", async () => {
    const statements: string[] = [];
    fake.sqlFault = (query) => {
      statements.push(query.trim().split(" ")[0] ?? "");
    };
    await getDb();
    expect(new Set(statements)).toEqual(new Set(["PRAGMA", "CREATE", "ALTER"]));
  });

  test("opens the database once, also when callers race on first use", async () => {
    const [a, b, c] = await Promise.all([getDb(), getDb(), getDb()]);
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(await getDb()).toBe(a);
    expect(loads()).toBe(1);
  });

  test("closeDb lets the next getDb open a fresh connection", async () => {
    const first = await getDb();
    await closeDb();
    const second = await getDb();
    expect(second).not.toBe(first);
    expect(loads()).toBe(2);
  });
});

describe("getDb on an existing install", () => {
  test("an install from before version tracking keeps its columns and rows", async () => {
    // user_version 0, yet the tables and some later columns already exist.
    sqlite().run(
      "CREATE TABLE thumbnails (id TEXT PRIMARY KEY, name TEXT NOT NULL, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL DEFAULT 0, canvasWidth INTEGER, canvasHeight INTEGER, folderId TEXT, archivedAt INTEGER)"
    );
    sqlite().run(
      "CREATE TABLE folders (id TEXT PRIMARY KEY, name TEXT NOT NULL, createdAt INTEGER NOT NULL, sortOrder INTEGER NOT NULL DEFAULT 0)"
    );
    sqlite().run(
      "INSERT INTO thumbnails (id, name, createdAt, folderId, archivedAt) VALUES ('t1', 'Kept', 5, 'f1', 9)"
    );
    sqlite().run(
      "INSERT INTO folders (id, name, createdAt, sortOrder) VALUES ('f1', 'Folder', 1, 3)"
    );

    await getDb();

    expect(userVersion()).toBe(LATEST);
    expect(tables()).toEqual(ALL_TABLES);
    expect(columns("thumbnails")).toContain("archiveFolderId");
    expect(columns("folders")).toEqual(
      expect.arrayContaining(["isCharacterSet", "color"])
    );
    expect(sqlite().query("SELECT * FROM thumbnails").all()).toEqual([
      {
        id: "t1",
        name: "Kept",
        createdAt: 5,
        updatedAt: 0,
        canvasWidth: null,
        canvasHeight: null,
        folderId: "f1",
        archivedAt: 9,
        archiveFolderId: null,
      },
    ]);
    expect(sqlite().query("SELECT * FROM folders").all()).toEqual([
      {
        id: "f1",
        name: "Folder",
        createdAt: 1,
        sortOrder: 3,
        isCharacterSet: 0,
        color: null,
      },
    ]);
  });

  test("a version 9 install only gains the recordings table", async () => {
    await getDb();
    await closeDb();
    sqlite().run("DROP TABLE recordings");
    sqlite().run("PRAGMA user_version = 9");
    sqlite().run(
      "INSERT INTO ai_projects (id, name, createdAt, updatedAt) VALUES ('p', 'Project', 1, 2)"
    );

    await getDb();

    expect(userVersion()).toBe(LATEST);
    expect(tables()).toContain("recordings");
    expect(sqlite().query("SELECT id FROM ai_projects").all()).toEqual([
      { id: "p" },
    ]);
  });

  test("an install already at the latest version runs no migration statement", async () => {
    await getDb();
    await closeDb();
    const statements: string[] = [];
    fake.sqlFault = (query) => {
      statements.push(query.trim());
    };
    await getDb();
    expect(statements.some((q) => q.includes("CREATE"))).toBe(false);
  });

  // Regression: up to 2.0.24 the setup could store its version while tables
  // were rolled back, and the library then stayed without them for good.
  test.each([9, LATEST])(
    "version %i with missing tables and columns is made complete, with its rows",
    async (version) => {
      await getDb();
      const schema = () =>
        sqlite().query("SELECT name FROM sqlite_master ORDER BY name").all();
      const complete = schema();
      await closeDb();
      sqlite().run("DROP TABLE folders");
      sqlite().run("DROP TABLE trash");
      sqlite().run("ALTER TABLE thumbnails DROP COLUMN archiveFolderId");
      sqlite().run(
        "INSERT INTO thumbnails (id, name, createdAt) VALUES ('t1', 'Kept', 5)"
      );
      sqlite().run(`PRAGMA user_version = ${version}`);

      await getDb();

      expect(userVersion()).toBe(LATEST);
      expect(schema()).toEqual(complete);
      expect(columns("folders")).toContain("color");
      expect(columns("thumbnails")).toContain("archiveFolderId");
      expect(sqlite().query("SELECT id, name FROM thumbnails").all()).toEqual([
        { id: "t1", name: "Kept" },
      ]);
    }
  );

  test("a database from a newer app version is opened as is, never downgraded", async () => {
    sqlite().run("PRAGMA user_version = 42");
    await getDb();
    expect(userVersion()).toBe(42);
    expect(tables()).toEqual([]);
    expect(await getSqliteSchemaVersion()).toBe(42);
  });
});

describe("getDb when a migration fails", () => {
  test("keeps the finished steps, closes the handle and goes on from there on the next call", async () => {
    fake.sqlFault = (query) => {
      if (query.includes("CREATE TABLE IF NOT EXISTS recordings")) {
        throw new Error("disk I/O error");
      }
    };

    await expect(getDb()).rejects.toThrow("disk I/O error");

    expect(userVersion()).toBe(9);
    expect(tables()).toEqual(ALL_TABLES.filter((t) => t !== "recordings"));
    sqlite().run(
      "INSERT INTO ai_projects (id, name, createdAt, updatedAt) VALUES ('p', 'Project', 1, 2)"
    );
    expect(
      fake.calls.filter((call) => call.command === "plugin:sql|close")
    ).toHaveLength(1);

    fake.sqlFault = null;
    await getDb();
    expect(userVersion()).toBe(LATEST);
    expect(tables()).toEqual(ALL_TABLES);
    expect(sqlite().query("SELECT id FROM ai_projects").all()).toEqual([
      { id: "p" },
    ]);
  });

  test("a step that stops after any of its statements is finished on the next call", async () => {
    let total = 0;
    fake.sqlFault = () => {
      total += 1;
    };
    await getDb();
    const schema = () =>
      sqlite().query("SELECT name, sql FROM sqlite_master ORDER BY name").all();
    const complete = schema();
    for (let stopAt = 1; stopAt <= total; stopAt++) {
      await closeDb();
      fake.reset();
      let seen = 0;
      fake.sqlFault = () => {
        seen += 1;
        if (seen === stopAt) {
          throw new Error("database is locked");
        }
      };
      await expect(getDb()).rejects.toThrow("database is locked");
      fake.sqlFault = null;
      await getDb();
      expect(userVersion()).toBe(LATEST);
      expect(schema()).toEqual(complete);
    }
  });

  test("an ALTER TABLE error other than a duplicate column is not swallowed", async () => {
    fake.sqlFault = (query) => {
      if (query.includes("ADD COLUMN folderId")) {
        throw new Error("no such table: thumbnails");
      }
    };
    await expect(getDb()).rejects.toThrow("no such table");
    expect(userVersion()).toBe(1);
  });
});
