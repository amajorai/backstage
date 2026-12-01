import {
  asyncApi,
  cloneValue,
  type FakeTauri,
  type LiveStores,
} from "@/test-support/fake-tauri-state";

// --- key value store ---------------------------------------------------------

interface LoadOptions {
  autoSave?: boolean | number;
  defaults?: Record<string, unknown>;
}

export function storeApi(state: FakeTauri, live: LiveStores) {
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

export function sqlApi(state: FakeTauri) {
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
