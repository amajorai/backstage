/**
 * In-memory stand-ins for the Tauri plugins that the app shell, library and
 * stores use: SQL (a real SQLite from `bun:sqlite`), the file system, the
 * key value store, paths, events, the opener and `invoke` (with an optional
 * secure storage, see `serveSecureStorage`). Tests import modules under test only
 * after `installFakeTauri()` has run.
 *
 * bun applies `mock.module` to the whole test run and later files can replace
 * a mock again, so every test file that needs these fakes installs them at
 * its own top level. Each install starts from an empty state, so no test file
 * depends on which file ran before it. After the file is done, the fakes hand
 * every call back to the module that was there before, so a later file that
 * does not install them sees what it saw before.
 */
import { afterAll, mock } from "bun:test";
import { posix } from "node:path";
import { fakeFs } from "@/test-support/fake-tauri-fs";
import {
  eventApi,
  openerApi,
  sqlApi,
  storeApi,
} from "@/test-support/fake-tauri-plugins";
import {
  APP_CACHE_DIR,
  APP_DATA_DIR,
  asyncApi,
  createState,
  type FakeTauri,
} from "@/test-support/fake-tauri-state";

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
const WINDOWS_ABSOLUTE = /^[A-Za-z]:[\\/]/;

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
  const { live, state } = createState();
  let active = true;
  afterAll(async () => {
    // lib/db keeps its connection in module state, which bun shares between
    // test files: close it while it still points at this file's database, so
    // the next file opens its own.
    const { closeDb } = await import("@/lib/db");
    await closeDb();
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
  const earlierEvent = (await import("@tauri-apps/api/event")) as AnyModule;
  const earlierOpener = (await import(
    "@tauri-apps/plugin-opener"
  )) as AnyModule;

  const fs = fakeFs(state);
  const store = storeApi(state, live);

  // `write_export`: the file comes as bytes and its place in a header
  const writeExport = (bytes: unknown, headers?: Record<string, string>) => {
    const target = new URLSearchParams(headers?.["x-target"]);
    return fs.writeFile(target.get("path") ?? "", bytes as Uint8Array, {
      createNew: target.get("replace") !== "true",
    });
  };

  const invoke = (
    command: string,
    args: Record<string, unknown> = {},
    options?: { headers?: Record<string, string> }
  ) => {
    state.calls.push({ command, args });
    const handler =
      state.commands.get(command) ??
      (command === "write_export"
        ? () => writeExport(args, options?.headers)
        : undefined);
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
        appCacheDir: () => APP_CACHE_DIR,
        tempDir: () => "/tmp",
        join: (...parts: string[]) => posix.join(...parts),
        dirname: (path: string) => posix.dirname(path),
        basename: (path: string, ext?: string) => posix.basename(path, ext),
        extname: (path: string) => posix.extname(path).slice(1),
        isAbsolute: (path: string) =>
          path.startsWith("/") || WINDOWS_ABSOLUTE.test(path),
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
  mock.module("@tauri-apps/api/event", () =>
    handOver(eventApi(state), earlierEvent, isActive)
  );
  mock.module("@tauri-apps/plugin-opener", () =>
    handOver(openerApi(state), earlierOpener, isActive)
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
