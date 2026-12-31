/**
 * State of the in-memory Tauri fakes (see fake-tauri.ts) and the small
 * helpers that the file system, store and SQL fakes share.
 */
import { Database as SqliteDatabase } from "bun:sqlite";
import { posix } from "node:path";

export const APP_DATA_DIR = "/app-data";
/** What `appCacheDir` gives; like the real one, without a trailing "/". */
export const APP_CACHE_DIR = "/app-cache";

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

export type EventHandler = (event: {
  event: string;
  id: number;
  payload: unknown;
}) => unknown;

export interface FakeTauri {
  /** Command name and arguments of every `invoke` call, in order. */
  calls: { args: Record<string, unknown>; command: string }[];
  /** Handlers for `invoke` commands; an unknown command rejects. */
  commands: Map<string, CommandHandler>;
  dirs: Set<string>;
  /** Delivers an event from the backend to every `listen` handler of it. */
  emit(event: string, payload?: unknown): Promise<void>;
  /**
   * Handlers registered with `listen` or `once`, by event name. `reset`
   * keeps them, since a module subscribes once when it loads.
   */
  listeners: Map<string, Set<EventHandler>>;
  /** URLs and paths given to the opener plugin, in order. */
  opened: string[];
  /** What the `secure_storage_*` commands hold (see `serveSecureStorage`). */
  secureStorage: Map<string, string>;
  /**
   * Serves the `secure_storage_store`, `_retrieve`, `_exists` and
   * `_remove_encrypted` commands from `secureStorage`.
   */
  serveSecureStorage(): void;
  files: Map<string, Uint8Array>;
  /** When each file was last written, in ms; a rename keeps it. */
  fileTimes: Map<string, number>;
  /** Called before every file system operation; throw to make it fail. */
  fsFault: ((operation: FsOperation, path: string) => void) | null;
  readText(path: string): string;
  /** Empties files, stores, databases, calls, handlers and secure storage. */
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
    listeners: new Map(),
    opened: [],
    secureStorage: new Map(),
    emit: async (event, payload) => {
      for (const handler of [...(state.listeners.get(event) ?? [])]) {
        await handler({ event, id: 0, payload });
      }
    },
    serveSecureStorage: () => {
      const vault = state.secureStorage;
      const key = (args: Record<string, unknown>) => String(args.key);
      state.commands.set("secure_storage_store", (args) => {
        vault.set(key(args), String(args.value));
      });
      state.commands.set(
        "secure_storage_retrieve",
        (args) => vault.get(key(args)) ?? null
      );
      state.commands.set("secure_storage_exists", (args) =>
        vault.has(key(args))
      );
      state.commands.set("secure_storage_remove_encrypted", (args) => {
        vault.delete(key(args));
      });
    },
    files: new Map(),
    fileTimes: new Map(),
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
      state.fileTimes.set(target, Date.now());
    },
    reset: () => {
      state.calls.length = 0;
      state.commands.clear();
      // Listeners stay: modules subscribe once when they load, as in the app.
      state.opened.length = 0;
      state.secureStorage.clear();
      state.files.clear();
      state.fileTimes.clear();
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
