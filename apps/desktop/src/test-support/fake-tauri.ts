/**
 * In-memory stand-ins for the Tauri plugins that the app shell, library and
 * stores use: SQL (a real SQLite from `bun:sqlite`), the file system, the
 * key value store, paths and `invoke`. Tests import modules under test only
 * after `installFakeTauri()` has run.
 *
 * bun applies `mock.module` to the whole test run and later files can replace
 * a mock again, so every test file that needs these fakes installs them at
 * its own top level. Each install starts from an empty state, so no test file
 * depends on which file ran before it. After the file is done, the fakes hand
 * every call back to the module that was there before, so a later file that
 * does not install them sees what it saw before.
 */
import { Database as SqliteDatabase } from "bun:sqlite";
import { afterAll, mock } from "bun:test";
import { posix } from "node:path";

export const APP_DATA_DIR = "/app-data";

export interface FakeFsEntry {
  isDirectory: boolean;
  isFile: boolean;
  isSymlink: boolean;
  name: string;
}

export type FsOperation =
  | "copyFile"
  | "exists"
  | "mkdir"
  | "readDir"
  | "readFile"
  | "remove"
  | "rename"
  | "size"
  | "stat"
  | "writeFile";

export type CommandHandler = (args: Record<string, unknown>) => unknown;

export interface FakeTauri {
  /** Command name and arguments of every `invoke` call, in order. */
  calls: { args: Record<string, unknown>; command: string }[];
  /** Handlers for `invoke` commands; an unknown command rejects. */
  commands: Map<string, CommandHandler>;
  dirs: Set<string>;
  files: Map<string, Uint8Array>;
  /** Called before every file system operation; throw to make it fail. */
  fsFault: ((operation: FsOperation, path: string) => void) | null;
  readText(path: string): string;
  /** Empties files, stores, databases, calls and handlers. */
  reset(): void;
  /** Forgets the in-memory store state, as an app restart would. */
  restart(): void;
  /** Called before every SQL statement; throw to make it fail. */
  sqlFault: ((query: string) => void) | null;
  /** Called before every key value store call; throw to make it fail. */
  storeFault: ((operation: string, name: string) => void) | null;
  /** The SQLite database behind `Database.load(path)`. */
  sqlite(path: string): SqliteDatabase;
  /** What each store file holds on disk (written by `save` or autosave). */
  storeFiles: Map<string, Map<string, unknown>>;
  writeText(path: string, text: string): void;
}

const normalize = (path: string): string => posix.normalize(path);
const parentOf = (path: string): string => posix.dirname(normalize(path));

function isInside(path: string, dir: string): boolean {
  return path === dir || path.startsWith(dir === "/" ? "/" : `${dir}/`);
}

function cloneValue<T>(value: T): T {
  return value === undefined ? value : structuredClone(value);
}

function createState(): FakeTauri {
  const sqliteByPath = new Map<string, SqliteDatabase>();
  const live = new Map<string, Map<string, unknown>>();
  const state: FakeTauri = {
    calls: [],
    commands: new Map(),
    dirs: new Set(["/", APP_DATA_DIR]),
    files: new Map(),
    fsFault: null,
    sqlFault: null,
    storeFault: null,
    storeFiles: new Map(),
    readText: (path) => {
      const bytes = state.files.get(normalize(path));
      if (!bytes) {
        throw new Error(`no file at ${path}`);
      }
      return new TextDecoder().decode(bytes);
    },
    writeText: (path, text) => {
      const target = normalize(path);
      let dir = parentOf(target);
      while (!state.dirs.has(dir)) {
        state.dirs.add(dir);
        dir = parentOf(dir);
      }
      state.files.set(target, new TextEncoder().encode(text));
    },
    reset: () => {
      state.calls.length = 0;
      state.commands.clear();
      state.files.clear();
      state.dirs.clear();
      state.dirs.add("/");
      state.dirs.add(APP_DATA_DIR);
      state.fsFault = null;
      state.sqlFault = null;
      state.storeFault = null;
      state.storeFiles.clear();
      live.clear();
      for (const db of sqliteByPath.values()) {
        db.close();
      }
      sqliteByPath.clear();
    },
    restart: () => {
      live.clear();
    },
    sqlite: (path) => {
      let db = sqliteByPath.get(path);
      if (!db) {
        db = new SqliteDatabase(":memory:");
        sqliteByPath.set(path, db);
      }
      return db;
    },
  };
  liveStores.set(state, live);
  return state;
}

const liveStores = new WeakMap<FakeTauri, Map<string, Map<string, unknown>>>();

type AsyncApi<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : T[K];
};

/** Makes every function of `api` return a promise, as the real plugins do. */
function asyncApi<T extends object>(api: T): AsyncApi<T> {
  const result: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(api)) {
    result[name] =
      typeof value === "function"
        ? (...args: unknown[]) => {
            try {
              return Promise.resolve(value(...args));
            } catch (error) {
              return Promise.reject(error);
            }
          }
        : value;
  }
  return result as AsyncApi<T>;
}

// --- file system -----------------------------------------------------------

function fsApi(state: FakeTauri) {
  const fault = (operation: FsOperation, path: string) => {
    state.fsFault?.(operation, normalize(path));
  };
  const existsSync = (path: string) =>
    state.files.has(path) || state.dirs.has(path);
  const requireParent = (path: string) => {
    if (!state.dirs.has(parentOf(path))) {
      throw new Error(`No such file or directory: ${parentOf(path)}`);
    }
  };
  const descendants = (dir: string) => ({
    dirs: [...state.dirs].filter((d) => isInside(d, dir)),
    files: [...state.files.keys()].filter((f) => isInside(f, dir)),
  });

  return {
    exists: (raw: string) => {
      fault("exists", raw);
      return existsSync(normalize(raw));
    },
    mkdir: (raw: string, options?: { recursive?: boolean }) => {
      fault("mkdir", raw);
      const path = normalize(raw);
      if (state.files.has(path)) {
        throw new Error(`File exists: ${path}`);
      }
      if (!options?.recursive) {
        if (state.dirs.has(path)) {
          throw new Error(`File exists: ${path}`);
        }
        requireParent(path);
        state.dirs.add(path);
        return;
      }
      let dir = path;
      while (!state.dirs.has(dir)) {
        state.dirs.add(dir);
        dir = parentOf(dir);
      }
    },
    readFile: (raw: string) => {
      fault("readFile", raw);
      const bytes = state.files.get(normalize(raw));
      if (!bytes) {
        throw new Error(`No such file: ${raw}`);
      }
      return new Uint8Array(bytes);
    },
    readTextFile: (raw: string) => {
      fault("readFile", raw);
      const bytes = state.files.get(normalize(raw));
      if (!bytes) {
        throw new Error(`No such file: ${raw}`);
      }
      return new TextDecoder().decode(bytes);
    },
    writeFile: (raw: string, data: Uint8Array) => {
      fault("writeFile", raw);
      const path = normalize(raw);
      requireParent(path);
      if (state.dirs.has(path)) {
        throw new Error(`Is a directory: ${path}`);
      }
      state.files.set(path, new Uint8Array(data));
    },
    writeTextFile: (raw: string, text: string) => {
      fault("writeFile", raw);
      const path = normalize(raw);
      requireParent(path);
      state.files.set(path, new TextEncoder().encode(text));
    },
    remove: (raw: string, options?: { recursive?: boolean }) => {
      fault("remove", raw);
      const path = normalize(raw);
      if (state.files.delete(path)) {
        return;
      }
      if (!state.dirs.has(path)) {
        throw new Error(`No such file or directory: ${path}`);
      }
      const inside = descendants(path);
      if (
        !options?.recursive &&
        (inside.files.length > 0 || inside.dirs.length > 1)
      ) {
        throw new Error(`Directory not empty: ${path}`);
      }
      for (const file of inside.files) {
        state.files.delete(file);
      }
      for (const dir of inside.dirs) {
        state.dirs.delete(dir);
      }
    },
    rename: (rawFrom: string, rawTo: string) => {
      fault("rename", rawFrom);
      const from = normalize(rawFrom);
      const to = normalize(rawTo);
      requireParent(to);
      const file = state.files.get(from);
      if (file) {
        state.files.delete(from);
        state.files.set(to, file);
        return;
      }
      if (!state.dirs.has(from)) {
        throw new Error(`No such file or directory: ${from}`);
      }
      const inside = descendants(from);
      for (const path of inside.files) {
        const bytes = state.files.get(path) as Uint8Array;
        state.files.delete(path);
        state.files.set(to + path.slice(from.length), bytes);
      }
      for (const dir of inside.dirs) {
        state.dirs.delete(dir);
        state.dirs.add(to + dir.slice(from.length));
      }
    },
    copyFile: (rawFrom: string, rawTo: string) => {
      fault("copyFile", rawFrom);
      const bytes = state.files.get(normalize(rawFrom));
      if (!bytes) {
        throw new Error(`No such file: ${rawFrom}`);
      }
      requireParent(normalize(rawTo));
      state.files.set(normalize(rawTo), new Uint8Array(bytes));
    },
    readDir: (raw: string): FakeFsEntry[] => {
      fault("readDir", raw);
      const path = normalize(raw);
      if (!state.dirs.has(path)) {
        throw new Error(`No such directory: ${path}`);
      }
      const entries: FakeFsEntry[] = [];
      for (const dir of state.dirs) {
        if (dir !== path && parentOf(dir) === path) {
          entries.push({
            name: posix.basename(dir),
            isDirectory: true,
            isFile: false,
            isSymlink: false,
          });
        }
      }
      for (const file of state.files.keys()) {
        if (parentOf(file) === path) {
          entries.push({
            name: posix.basename(file),
            isDirectory: false,
            isFile: true,
            isSymlink: false,
          });
        }
      }
      return entries.sort((a, b) => (a.name < b.name ? -1 : 1));
    },
    size: (raw: string) => {
      fault("size", raw);
      const path = normalize(raw);
      if (!existsSync(path)) {
        throw new Error(`No such file or directory: ${path}`);
      }
      let total = 0;
      for (const file of descendants(path).files) {
        total += (state.files.get(file) as Uint8Array).byteLength;
      }
      return total;
    },
    stat: (raw: string) => {
      fault("stat", raw);
      const path = normalize(raw);
      const file = state.files.get(path);
      if (!(file || state.dirs.has(path))) {
        throw new Error(`No such file or directory: ${path}`);
      }
      return {
        isDirectory: !file,
        isFile: Boolean(file),
        isSymlink: false,
        size: file?.byteLength ?? 0,
        mtime: null,
        atime: null,
        birthtime: null,
      };
    },
  };
}

// --- key value store ---------------------------------------------------------

interface LoadOptions {
  autoSave?: boolean | number;
  defaults?: Record<string, unknown>;
}

function storeApi(state: FakeTauri) {
  /** Runs `storeFault` before each call of a store handle. */
  const withFault = <T extends Record<string, (...args: never[]) => unknown>>(
    name: string,
    api: T
  ): T => {
    const result: Record<string, unknown> = {};
    for (const [operation, fn] of Object.entries(api)) {
      result[operation] = (...args: never[]) => {
        state.storeFault?.(operation, name);
        return fn(...args);
      };
    }
    return result as T;
  };
  const live = liveStores.get(state) as Map<string, Map<string, unknown>>;
  const persist = (name: string, values: Map<string, unknown>) => {
    state.storeFiles.set(
      name,
      new Map([...values].map(([k, v]) => [k, cloneValue(v)]))
    );
  };
  const open = (name: string, options?: LoadOptions) => {
    let values = live.get(name);
    if (!values) {
      const saved = state.storeFiles.get(name);
      values = saved
        ? new Map([...saved].map(([k, v]) => [k, cloneValue(v)]))
        : new Map(Object.entries(options?.defaults ?? {}));
      live.set(name, values);
    }
    const map = values;
    const autoSave = options?.autoSave !== false;
    const changed = () => {
      if (autoSave) {
        persist(name, map);
      }
    };
    return asyncApi(
      withFault(name, {
        get: (key: string) => cloneValue(map.get(key)),
        has: (key: string) => map.has(key),
        set: (key: string, value: unknown) => {
          map.set(key, cloneValue(value));
          changed();
        },
        delete: (key: string) => {
          const had = map.delete(key);
          changed();
          return had;
        },
        clear: () => {
          map.clear();
          changed();
        },
        keys: () => [...map.keys()],
        values: () => [...map.values()].map(cloneValue),
        entries: () =>
          [...map].map(([k, v]) => [k, cloneValue(v)] as [string, unknown]),
        length: () => map.size,
        save: () => persist(name, map),
        reload: () => {
          const saved = state.storeFiles.get(name);
          map.clear();
          for (const [k, v] of saved ?? []) {
            map.set(k, cloneValue(v));
          }
        },
        close: () => undefined,
      })
    );
  };
  return asyncApi({
    load: (name: string, options?: LoadOptions) => {
      state.storeFault?.("load", name);
      return open(name, options);
    },
    getStore: (name: string) =>
      live.has(name) ? open(name, { autoSave: false }) : null,
  });
}

// --- SQL -------------------------------------------------------------------

function toSqlite(query: string): string {
  // tauri-plugin-sql takes `$1` style placeholders; SQLite reads `?1`.
  return query.replace(/\$(\d+)/g, "?$1");
}

function toBindings(values: unknown[] | undefined) {
  return (values ?? []).map((value) => {
    if (value === undefined) {
      return null;
    }
    if (typeof value === "boolean") {
      return value ? 1 : 0;
    }
    if (value !== null && typeof value === "object") {
      return JSON.stringify(value);
    }
    return value as string | number | null;
  });
}

function sqlApi(state: FakeTauri) {
  class FakeDatabase {
    readonly path: string;
    constructor(path: string) {
      this.path = path;
    }
    static load(path: string) {
      state.calls.push({ command: "plugin:sql|load", args: { db: path } });
      return Promise.resolve(new FakeDatabase(path));
    }
    static get(path: string) {
      return new FakeDatabase(path);
    }
    execute(query: string, values?: unknown[]) {
      state.sqlFault?.(query);
      const result = state
        .sqlite(this.path)
        .query(toSqlite(query))
        .run(...toBindings(values));
      return Promise.resolve({
        rowsAffected: result.changes,
        lastInsertId: Number(result.lastInsertRowid),
      });
    }
    select<T>(query: string, values?: unknown[]): Promise<T> {
      state.sqlFault?.(query);
      const rows = state
        .sqlite(this.path)
        .query(toSqlite(query))
        .all(...toBindings(values));
      return Promise.resolve(rows as T);
    }
    close() {
      state.calls.push({
        command: "plugin:sql|close",
        args: { db: this.path },
      });
      return Promise.resolve(true);
    }
  }
  return FakeDatabase;
}

// --- logger ----------------------------------------------------------------

const silent = () => undefined;
const silentLogger = {
  debug: silent,
  error: silent,
  info: silent,
  warn: silent,
};

// --- install ---------------------------------------------------------------

type AnyModule = Record<string, unknown>;

const CLASS_NAME = /^[A-Z]/;

/**
 * Wraps each function of `fake` so it runs while this file's tests run and
 * calls the earlier module's function of the same name afterwards.
 */
function handOver(fake: AnyModule, earlier: AnyModule, active: () => boolean) {
  const result: AnyModule = { ...earlier };
  for (const [name, value] of Object.entries(fake)) {
    const previous = earlier[name];
    if (typeof value !== "function" || CLASS_NAME.test(name)) {
      result[name] = value;
      continue;
    }
    result[name] = (...args: unknown[]) => {
      if (active() || typeof previous !== "function") {
        return (value as (...a: unknown[]) => unknown)(...args);
      }
      return (previous as (...a: unknown[]) => unknown)(...args);
    };
  }
  return result;
}

export async function installFakeTauri(): Promise<FakeTauri> {
  const state = createState();
  let active = true;
  afterAll(() => {
    active = false;
    state.reset();
  });
  const isActive = () => active;

  const earlierCore = (await import("@tauri-apps/api/core")) as AnyModule;
  const earlierPath = (await import("@tauri-apps/api/path")) as AnyModule;
  const earlierFs = (await import("@tauri-apps/plugin-fs")) as AnyModule;
  const earlierStore = (await import("@tauri-apps/plugin-store")) as AnyModule;
  const earlierSql = (await import("@tauri-apps/plugin-sql")) as AnyModule;
  const earlierLogger = (await import("@/lib/logger")) as AnyModule;
  const earlierFsUtils = (await import("@/lib/fs-utils")) as AnyModule;

  const fs = asyncApi(fsApi(state));
  const store = storeApi(state);

  const invoke = (command: string, args: Record<string, unknown> = {}) => {
    state.calls.push({ command, args });
    const handler = state.commands.get(command);
    if (!handler) {
      return Promise.reject(new Error(`unexpected command ${command}`));
    }
    try {
      return Promise.resolve(handler(args));
    } catch (error) {
      return Promise.reject(error);
    }
  };

  mock.module("@tauri-apps/api/core", () =>
    handOver(
      {
        invoke,
        convertFileSrc: (path: string) => `asset://localhost${path}`,
      },
      earlierCore,
      isActive
    )
  );
  mock.module("@tauri-apps/api/path", () =>
    handOver(
      asyncApi({
        appDataDir: () => APP_DATA_DIR,
        appLocalDataDir: () => APP_DATA_DIR,
        appConfigDir: () => APP_DATA_DIR,
        tempDir: () => "/tmp",
        join: (...parts: string[]) => posix.join(...parts),
        dirname: (path: string) => posix.dirname(path),
        basename: (path: string, ext?: string) => posix.basename(path, ext),
        extname: (path: string) => posix.extname(path).slice(1),
      }),
      earlierPath,
      isActive
    )
  );
  mock.module("@tauri-apps/plugin-fs", () =>
    handOver(fs as AnyModule, earlierFs, isActive)
  );
  mock.module("@tauri-apps/plugin-store", () =>
    handOver(store as AnyModule, earlierStore, isActive)
  );
  const FakeDatabase = sqlApi(state);
  const EarlierDatabase = earlierSql.default as {
    get: (p: string) => unknown;
    load: (p: string) => Promise<unknown>;
  };
  mock.module("@tauri-apps/plugin-sql", () => ({
    ...earlierSql,
    default: {
      load: (path: string) =>
        active ? FakeDatabase.load(path) : EarlierDatabase.load(path),
      get: (path: string) =>
        active ? FakeDatabase.get(path) : EarlierDatabase.get(path),
    },
  }));
  // Keep the logger object that was there before, not the module namespace:
  // bun updates the namespace in place, so reading `logger` from it later
  // would find this fake again and call itself forever.
  const previousLogger = (earlierLogger.logger ?? silentLogger) as LoggerLike;
  mock.module("@/lib/logger", () => ({
    ...earlierLogger,
    logger: {
      debug: (...a: unknown[]) =>
        active ? silent() : callLogger(previousLogger, "debug", a),
      error: (...a: unknown[]) =>
        active ? silent() : callLogger(previousLogger, "error", a),
      info: (...a: unknown[]) =>
        active ? silent() : callLogger(previousLogger, "info", a),
      warn: (...a: unknown[]) =>
        active ? silent() : callLogger(previousLogger, "warn", a),
    },
  }));
  mock.module("@/lib/fs-utils", () =>
    handOver(
      {
        ensureDir: async (path: string) => {
          if (!(await fs.exists(path))) {
            await fs.mkdir(path, { recursive: true });
          }
        },
      },
      earlierFsUtils,
      isActive
    )
  );
  return state;
}

type LoggerLike = Record<string, ((...a: unknown[]) => unknown) | undefined>;

function callLogger(logger: LoggerLike, level: string, args: unknown[]) {
  return logger[level]?.(...args);
}
