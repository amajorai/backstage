// The demo's database: a real SQLite (sql.js, loaded by index.html from
// `vendor/`) that lives in memory. It answers the commands of
// tauri-plugin-sql, so `lib/db.ts` and its migrations run unchanged.

interface SqlStatement {
  bind(values: unknown[]): boolean;
  free(): boolean;
  getAsObject(): Record<string, unknown>;
  step(): boolean;
}

interface SqlDatabase {
  exec(sql: string): { values: unknown[][] }[];
  getRowsModified(): number;
  prepare(sql: string): SqlStatement;
  run(sql: string, values?: unknown[]): void;
}

interface SqlModule {
  Database: new () => SqlDatabase;
}

declare global {
  interface Window {
    initSqlJs?: (config: {
      locateFile: (file: string) => string;
    }) => Promise<SqlModule>;
  }
}

const NUMBERED_PLACEHOLDER = /\$(\d+)/g;

let sqlModule: SqlModule | null = null;
const databases = new Map<string, SqlDatabase>();

export const loadSqlite = async (): Promise<void> => {
  if (!window.initSqlJs) {
    throw new Error("The demo database could not load.");
  }
  sqlModule = await window.initSqlJs({
    locateFile: (file) => `${import.meta.env.BASE_URL}vendor/${file}`,
  });
};

const open = (name: string): SqlDatabase => {
  let database = databases.get(name);
  if (!database) {
    if (!sqlModule) {
      throw new Error("The demo database is not ready.");
    }
    database = new sqlModule.Database();
    databases.set(name, database);
  }
  return database;
};

// tauri-plugin-sql takes `$1` placeholders; SQLite numbers them as `?1`.
const toSqlite = (query: string): string =>
  query.replace(NUMBERED_PLACEHOLDER, "?$1");

const toBindings = (values: unknown): unknown[] =>
  (Array.isArray(values) ? values : []).map((value) => {
    if (value === undefined) {
      return null;
    }
    if (typeof value === "boolean") {
      return value ? 1 : 0;
    }
    if (value !== null && typeof value === "object") {
      return JSON.stringify(value);
    }
    return value;
  });

export const sqlCommand = (
  name: string,
  record: Record<string, unknown>
): unknown => {
  const dbName = String(record.db ?? "sqlite:gallery.db");
  if (name === "load") {
    open(dbName);
    return dbName;
  }
  if (name === "close") {
    return true;
  }
  const database = open(dbName);
  const query = toSqlite(String(record.query ?? ""));
  const bindings = toBindings(record.values);
  if (name === "execute") {
    database.run(query, bindings);
    const changed = database.getRowsModified();
    const lastId = database.exec("SELECT last_insert_rowid()")[0]?.values[0];
    return [changed, Number(lastId?.[0] ?? 0)];
  }
  if (name === "select") {
    const statement = database.prepare(query);
    const rows: Record<string, unknown>[] = [];
    try {
      statement.bind(bindings);
      while (statement.step()) {
        rows.push(statement.getAsObject());
      }
    } finally {
      statement.free();
    }
    return rows;
  }
  return null;
};
