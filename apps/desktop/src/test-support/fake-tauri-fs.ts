import { posix } from "node:path";
import {
  asyncApi,
  type FakeFsEntry,
  type FakeTauri,
  type FsOperation,
  isInside,
  normalize,
  parentOf,
} from "@/test-support/fake-tauri-state";

/** The `@tauri-apps/plugin-fs` calls the app uses, on the in-memory files. */
export function fakeFs(state: FakeTauri) {
  return asyncApi(fsApi(state));
}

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
  const write = (path: string, bytes: Uint8Array) => {
    state.files.set(path, bytes);
    state.fileTimes.set(path, Date.now());
  };
  const move = (from: string, to: string) => {
    const time = state.fileTimes.get(from);
    state.files.set(to, state.files.get(from) as Uint8Array);
    state.files.delete(from);
    state.fileTimes.delete(from);
    if (time !== undefined) {
      state.fileTimes.set(to, time);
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
    writeFile: (
      raw: string,
      data: Uint8Array,
      options?: { append?: boolean; createNew?: boolean }
    ) => {
      fault("writeFile", raw);
      const path = normalize(raw);
      requireParent(path);
      if (state.dirs.has(path)) {
        throw new Error(`Is a directory: ${path}`);
      }
      if (options?.createNew && state.files.has(path)) {
        throw new Error(`File exists: ${path}`);
      }
      const before = options?.append ? state.files.get(path) : undefined;
      const from = before?.byteLength ?? 0;
      const bytes = new Uint8Array(from + data.length);
      bytes.set(before ?? []);
      bytes.set(data, from);
      write(path, bytes);
    },
    writeTextFile: (raw: string, text: string) => {
      fault("writeFile", raw);
      const path = normalize(raw);
      requireParent(path);
      write(path, new TextEncoder().encode(text));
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
      if (state.files.has(from)) {
        move(from, to);
        return;
      }
      if (!state.dirs.has(from)) {
        throw new Error(`No such file or directory: ${from}`);
      }
      const inside = descendants(from);
      for (const path of inside.files) {
        move(path, to + path.slice(from.length));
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
      write(normalize(rawTo), new Uint8Array(bytes));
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
      const time = state.fileTimes.get(path);
      if (!(file || state.dirs.has(path))) {
        throw new Error(`No such file or directory: ${path}`);
      }
      return {
        isDirectory: !file,
        isFile: Boolean(file),
        isSymlink: false,
        size: file?.byteLength ?? 0,
        mtime: time === undefined ? null : new Date(time),
        atime: null,
        birthtime: null,
      };
    },
  };
}
