/**
 * State of the in-memory Tauri fakes (see fake-tauri.ts) and the small
 * helpers that the file system, store and SQL fakes share.
 */
import { Database as SqliteDatabase } from "bun:sqlite";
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

export const normalize = (path: string): string => posix.normalize(path);
export const parentOf = (path: string): string =>
  posix.dirname(normalize(path));

export function isInside(path: string, dir: string): boolean {
  return path === dir || path.startsWith(dir === "/" ? "/" : `${dir}/`);
}

export function cloneValue<T>(value: T): T {
  return value === undefined ? value : structuredClone(value);
}

export type LiveStores = Map<string, Map<string, unknown>>;

/** A fresh empty state and the live (not yet saved) values of its stores. */
export function createState(): { live: LiveStores; state: FakeTauri } {
  const sqliteByPath = new Map<string, SqliteDatabase>();
  const live: LiveStores = new Map();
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
  return { live, state };
}

type AsyncApi<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : T[K];
};

/** Makes every function of `api` return a promise, as the real plugins do. */
export function asyncApi<T extends object>(api: T): AsyncApi<T> {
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
