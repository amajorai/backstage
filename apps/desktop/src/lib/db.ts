import Database from "@tauri-apps/plugin-sql";
import { logger } from "@/lib/logger";

let db: Database | null = null;
let dbInitPromise: Promise<Database> | null = null;

// Bump this whenever you add a new migration below.
const TARGET_SCHEMA_VERSION = 10;

type MigrationFn = (database: Database) => Promise<void>;

/**
 * SQLite throws on `ALTER TABLE ... ADD COLUMN` when the column already exists.
 * That's intolerable for our bootstrap path: a user on a pre-tracker install
 * may already have any subset of v1-v6 columns/tables but report
 * `user_version = 0`. Every migration step needs to be safely re-runnable.
 *
 * `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS` already are.
 * For ADD COLUMN, swallow the specific "duplicate column name" error and
 * rethrow anything else.
 */
async function safeAddColumn(database: Database, sql: string): Promise<void> {
  try {
    await database.execute(sql);
  } catch (err) {
    const msg = String(err).toLowerCase();
    if (msg.includes("duplicate column name")) {
      return;
    }
    throw err;
  }
}

const migrations: Record<number, MigrationFn> = {
  1: async (database) => {
    await database.execute(`
      CREATE TABLE IF NOT EXISTS thumbnails (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        createdAt INTEGER NOT NULL,
        updatedAt INTEGER NOT NULL DEFAULT 0,
        canvasWidth INTEGER,
        canvasHeight INTEGER
      )
    `);
    await database.execute(`
      CREATE TABLE IF NOT EXISTS trash (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        deletedAt INTEGER NOT NULL,
        originalCreatedAt INTEGER NOT NULL,
        originalUpdatedAt INTEGER NOT NULL,
        canvasWidth INTEGER,
        canvasHeight INTEGER
      )
    `);
    await database.execute(`
      CREATE TABLE IF NOT EXISTS project_revisions (
        id TEXT PRIMARY KEY,
        projectId TEXT NOT NULL,
        createdAt INTEGER NOT NULL,
        name TEXT NOT NULL
      )
    `);
    await database.execute(
      "CREATE INDEX IF NOT EXISTS idx_project_revisions_projectId ON project_revisions(projectId, createdAt)"
    );
    await database.execute(`
      CREATE TABLE IF NOT EXISTS folders (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        createdAt INTEGER NOT NULL
      )
    `);
  },
  2: async (database) => {
    await safeAddColumn(
      database,
      "ALTER TABLE thumbnails ADD COLUMN folderId TEXT"
    );
    await safeAddColumn(
      database,
      "ALTER TABLE folders ADD COLUMN sortOrder INTEGER NOT NULL DEFAULT 0"
    );
  },
  3: async (database) => {
    await safeAddColumn(
      database,
      "ALTER TABLE folders ADD COLUMN isCharacterSet INTEGER NOT NULL DEFAULT 0"
    );
    await safeAddColumn(database, "ALTER TABLE folders ADD COLUMN color TEXT");
  },
  4: async (database) => {
    await safeAddColumn(
      database,
      "ALTER TABLE thumbnails ADD COLUMN archivedAt INTEGER"
    );
    await safeAddColumn(
      database,
      "ALTER TABLE thumbnails ADD COLUMN archiveFolderId TEXT"
    );
    await database.execute(`
      CREATE TABLE IF NOT EXISTS archive_folders (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        createdAt INTEGER NOT NULL,
        sortOrder INTEGER NOT NULL DEFAULT 0,
        color TEXT
      )
    `);
  },
  5: async (database) => {
    await database.execute(`
      CREATE TABLE IF NOT EXISTS ai_projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        createdAt INTEGER NOT NULL,
        updatedAt INTEGER NOT NULL
      )
    `);
  },
  6: async (database) => {
    await database.execute(`
      CREATE TABLE IF NOT EXISTS yt_favourites (
        videoId TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        channelTitle TEXT NOT NULL,
        thumbnailUrl TEXT NOT NULL,
        viewCount INTEGER NOT NULL DEFAULT 0,
        likeCount INTEGER NOT NULL DEFAULT 0,
        commentCount INTEGER NOT NULL DEFAULT 0,
        publishedAt TEXT NOT NULL,
        durationSeconds INTEGER NOT NULL DEFAULT 0,
        savedAt INTEGER NOT NULL
      )
    `);
  },
  7: async (_database) => {
    // Schema version tracking introduced — no structural changes needed.
    // Future migrations go here as version 8, 9, etc.
  },
  8: async (database) => {
    await database.execute(`
      CREATE TABLE IF NOT EXISTS yt_collections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT,
        sortOrder INTEGER NOT NULL DEFAULT 0,
        createdAt INTEGER NOT NULL,
        updatedAt INTEGER NOT NULL
      )
    `);
    await database.execute(`
      CREATE TABLE IF NOT EXISTS yt_collection_items (
        collectionId TEXT NOT NULL,
        videoId TEXT NOT NULL,
        addedAt INTEGER NOT NULL,
        PRIMARY KEY (collectionId, videoId)
      )
    `);
    await database.execute(
      "CREATE INDEX IF NOT EXISTS idx_yt_collection_items_videoId ON yt_collection_items(videoId)"
    );
  },
  9: async (database) => {
    await database.execute(`
      CREATE TABLE IF NOT EXISTS yt_thumbnail_history (
        id TEXT PRIMARY KEY,
        videoId TEXT NOT NULL,
        thumbnailUrl TEXT NOT NULL,
        projectId TEXT,
        note TEXT,
        uploadedAt INTEGER NOT NULL
      )
    `);
    await database.execute(
      "CREATE INDEX IF NOT EXISTS idx_yt_thumbnail_history_videoId ON yt_thumbnail_history(videoId, uploadedAt)"
    );
  },
  10: async (database) => {
    // Screen recordings and imported videos (studio). The project folder and
    // its project.json stay the source of truth; this is the library index
    // (listing, sorting, trash). See studio/lib/recording-library.ts.
    await database.execute(`
      CREATE TABLE IF NOT EXISTS recordings (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        projectDir TEXT NOT NULL,
        kind TEXT,
        createdAt INTEGER NOT NULL,
        updatedAt INTEGER NOT NULL,
        durationMs INTEGER,
        width INTEGER,
        height INTEGER,
        posterPath TEXT,
        deletedAt INTEGER,
        folderId TEXT
      )
    `);
    await database.execute(
      "CREATE INDEX IF NOT EXISTS idx_recordings_deletedAt ON recordings(deletedAt, createdAt)"
    );
  },
};

/** Every table, with the columns that a later migration added to it. */
const TABLES: Record<string, string[]> = {
  thumbnails: ["folderId", "archivedAt", "archiveFolderId"],
  trash: [],
  project_revisions: [],
  folders: ["sortOrder", "isCharacterSet", "color"],
  archive_folders: [],
  ai_projects: [],
  yt_favourites: [],
  yt_collections: [],
  yt_collection_items: [],
  yt_thumbnail_history: [],
  recordings: [],
};

/**
 * Up to 2.0.24 the setup could store the version while some of its tables
 * were rolled back. Such a library says that it is up to date, but pictures
 * or folders cannot be saved in it.
 */
async function isComplete(database: Database): Promise<boolean> {
  const rows = await database.select<{ name: string; sql: string | null }[]>(
    "SELECT name, sql FROM sqlite_master WHERE type = 'table'"
  );
  const found = new Map(rows.map((row) => [row.name, row.sql ?? ""]));
  return Object.entries(TABLES).every(([table, columns]) => {
    const sql = found.get(table);
    return sql !== undefined && columns.every((column) => sql.includes(column));
  });
}

async function runMigrations(database: Database): Promise<void> {
  const rows = await database.select<[{ user_version: number }]>(
    "PRAGMA user_version"
  );
  const current = rows[0]?.user_version ?? 0;

  if (current > TARGET_SCHEMA_VERSION) {
    return;
  }
  if (current === TARGET_SCHEMA_VERSION && (await isComplete(database))) {
    return;
  }

  logger.info(
    { from: current, to: TARGET_SCHEMA_VERSION },
    "[DB] Running migrations"
  );

  // No BEGIN / COMMIT here: the SQL plugin runs each statement on any of its
  // connections, so one can miss the transaction, wait for its lock and fail.
  // Every migration can run again (CREATE IF NOT EXISTS, safeAddColumn) and
  // the version is stored after each one, so a setup that stops goes on from
  // there at the next try. The same holds for an install from before version
  // tracking, which already has some of the tables and columns. All steps run,
  // also those the stored version says are done: see isComplete.
  for (let v = 1; v <= TARGET_SCHEMA_VERSION; v++) {
    const fn = migrations[v];
    try {
      if (fn) {
        logger.info({ version: v }, "[DB] Applying migration");
        await fn(database);
      }
      await database.execute(`PRAGMA user_version = ${v}`);
    } catch (err) {
      logger.error({ err, version: v }, "[DB] Migration failed");
      throw err;
    }
  }
}

async function initDb(): Promise<Database> {
  logger.info("[DB] Initializing shared database...");
  const database = await Database.load("sqlite:gallery.db");
  logger.info("[DB] Database connection established");

  try {
    await database.execute("PRAGMA journal_mode=WAL;");
    await database.execute("PRAGMA synchronous=NORMAL;");
    await runMigrations(database);
  } catch (err) {
    // Close the handle so we don't leak it, and clear the cached promise so a
    // subsequent getDb() call gets a fresh attempt rather than re-awaiting a
    // permanently-rejected promise.
    try {
      await database.close();
    } catch {
      // ignore close errors during cleanup
    }
    dbInitPromise = null;
    throw err;
  }

  logger.info("[DB] Ready");
  return database;
}

export async function getDb(): Promise<Database> {
  if (db) {
    return db;
  }
  if (!dbInitPromise) {
    dbInitPromise = initDb();
  }
  db = await dbInitPromise;
  return db;
}

export async function closeDb(): Promise<void> {
  if (db) {
    await db.close();
    db = null;
    dbInitPromise = null;
  }
}

/** Returns the SQLite `PRAGMA user_version` — the current schema version. */
export async function getSqliteSchemaVersion(): Promise<number> {
  const database = await getDb();
  const rows = await database.select<[{ user_version: number }]>(
    "PRAGMA user_version"
  );
  return rows[0]?.user_version ?? 0;
}
