// Answers for the Tauri plugin commands the app sends (`plugin:<name>|<cmd>`):
// files, paths, the key value store, dialogs, the window and a few small ones.
// The wire formats follow the plugins' own JavaScript (see node_modules).

import { isDownload, offerDownload, openDialog, saveDialog } from "./dialogs";
import { demoFontsReady } from "./fonts";
import { demoHost } from "./host";
import {
  APP_CACHE_DIR,
  APP_DATA_DIR,
  baseName,
  copyFile,
  DOWNLOADS_DIR,
  exists,
  mkdir,
  normalize,
  parentOf,
  readDir,
  readFile,
  remove,
  rename,
  sizeOf,
  stat,
  writeFile,
} from "./vfs";

type Row = Record<string, unknown>;

export interface InvokeOptions {
  headers?: Record<string, string>;
}

// --- key value store: one map per store file, addressed by resource id -----

const storeSeeds: Record<string, Row> = {};
const stores = new Map<number, Map<string, unknown>>();
const storeIds = new Map<string, number>();

/** Values a store file starts with (the demo's settings). */
export const seedStore = (file: string, values: Row): void => {
  storeSeeds[file] = values;
};

const storeCommand = (name: string, record: Row): unknown => {
  if (name === "load" || name === "get_store") {
    const file = String(record.path ?? "store.json");
    let rid = storeIds.get(file);
    if (rid === undefined) {
      rid = storeIds.size + 100;
      storeIds.set(file, rid);
      stores.set(rid, new Map(Object.entries(storeSeeds[file] ?? {})));
    }
    return rid;
  }
  const store = stores.get(Number(record.rid));
  if (!store) {
    throw new Error(`Unknown store ${String(record.rid)}`);
  }
  const key = String(record.key);
  switch (name) {
    case "get":
      return store.has(key) ? [store.get(key), true] : [null, false];
    case "set":
      store.set(key, record.value);
      return null;
    case "has":
      return store.has(key);
    case "delete":
      return store.delete(key);
    case "keys":
      return [...store.keys()];
    case "values":
      return [...store.values()];
    case "entries":
      return [...store.entries()];
    case "length":
      return store.size;
    case "clear":
    case "reset":
      store.clear();
      return null;
    default:
      return null;
  }
};

// --- files -----------------------------------------------------------------

/** A design's layers: its text is drawn on a canvas with the demo's fonts. */
const LAYERS_FILE = /\/layers\.json$/;

const toBuffer = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;

const fsCommand = async (
  name: string,
  args: unknown,
  options?: InvokeOptions
): Promise<unknown> => {
  if (name === "write_file" || name === "write_text_file") {
    const path = decodeURIComponent(options?.headers?.path ?? "");
    const bytes = args as Uint8Array;
    writeFile(path, bytes);
    if (isDownload(path)) {
      offerDownload(path, bytes);
    }
    return null;
  }
  const record = (args ?? {}) as Row;
  const path = String(record.path ?? "");
  switch (name) {
    case "exists":
      return exists(path);
    case "mkdir":
      mkdir(path);
      return null;
    case "read_file":
    case "read_text_file":
      if (LAYERS_FILE.test(normalize(path))) {
        await demoFontsReady();
      }
      return toBuffer(await readFile(path));
    case "read_dir":
      return readDir(path);
    case "remove":
      remove(path);
      return null;
    case "rename":
      rename(String(record.oldPath), String(record.newPath));
      return null;
    case "copy_file":
      copyFile(String(record.fromPath), String(record.toPath));
      return null;
    case "stat":
    case "lstat":
      return stat(path);
    case "size":
      return sizeOf(path);
    default:
      return null;
  }
};

// --- paths -----------------------------------------------------------------

const DIRECTORY_DOWNLOAD = 7;
const DIRECTORY_APP_CACHE = 16;

const baseDirectory = (id: unknown): string => {
  if (id === DIRECTORY_APP_CACHE) {
    return APP_CACHE_DIR;
  }
  return id === DIRECTORY_DOWNLOAD ? DOWNLOADS_DIR : APP_DATA_DIR;
};

const pathCommand = (name: string, record: Row): unknown => {
  const path = String(record.path ?? "");
  switch (name) {
    case "resolve_directory":
      return normalize(`${baseDirectory(record.directory)}/${path}`);
    case "join":
    case "resolve":
      return normalize((record.paths as string[]).join("/"));
    case "normalize":
      return normalize(path);
    case "is_absolute":
      return path.startsWith("/");
    case "dirname":
      return parentOf(normalize(path));
    case "basename": {
      const name_ = baseName(normalize(path));
      const ext = record.ext ? String(record.ext) : "";
      return ext && name_.endsWith(ext) ? name_.slice(0, -ext.length) : name_;
    }
    case "extname": {
      const file = baseName(normalize(path));
      return file.includes(".") ? (file.split(".").at(-1) ?? "") : "";
    }
    default:
      return path;
  }
};

// --- window ----------------------------------------------------------------

const windowCommand = (name: string): unknown => {
  switch (name) {
    case "is_maximized":
    case "is_fullscreen":
      return Boolean(document.fullscreenElement);
    case "is_minimized":
      return false;
    case "is_focused":
    case "is_visible":
    case "is_decorated":
    case "is_resizable":
      return true;
    case "scale_factor":
      return window.devicePixelRatio || 1;
    case "inner_size":
    case "outer_size":
      return { width: window.innerWidth, height: window.innerHeight };
    case "inner_position":
    case "outer_position":
      return { x: 0, y: 0 };
    case "available_monitors":
      return [];
    case "current_monitor":
    case "primary_monitor":
      return null;
    case "title":
      return "Backstage";
    case "close":
    case "destroy":
      demoHost.close();
      return null;
    case "toggle_maximize":
    case "maximize":
    case "set_fullscreen":
      demoHost.toggleFullscreen();
      return null;
    default:
      return null;
  }
};

// --- everything else -------------------------------------------------------

const smallCommand = (plugin: string, name: string, record: Row): unknown => {
  const command = `${plugin}|${name}`;
  switch (command) {
    case "app|version":
      // biome-ignore lint/correctness/noUndeclaredVariables: set by Vite (vite.config.ts)
      return __DEMO_APP_VERSION__;
    case "app|name":
      return "Backstage";
    case "app|tauri_version":
      return "2.0.0";
    case "updater|check":
      return null;
    case "autostart|is_enabled":
      return false;
    case "opener|open_url":
      window.open(String(record.url), "_blank", "noopener,noreferrer");
      return null;
    case "process|restart":
      window.location.reload();
      return null;
    case "process|exit":
      demoHost.close();
      return null;
    default:
      return null;
  }
};

/** Answers one `plugin:<plugin>|<name>` command. */
export const pluginCommand = async (
  plugin: string,
  name: string,
  args: unknown,
  options?: InvokeOptions
): Promise<unknown> => {
  const record = (args ?? {}) as Row;
  switch (plugin) {
    case "fs":
      return await fsCommand(name, args, options);
    case "store":
      return storeCommand(name, record);
    case "path":
      return pathCommand(name, record);
    case "window":
    case "webview":
      return windowCommand(name);
    case "dialog": {
      const dialogOptions = (record.options ?? {}) as Row;
      if (name === "open") {
        return await openDialog(dialogOptions);
      }
      if (name === "save") {
        return saveDialog(dialogOptions);
      }
      // message, ask and confirm: there is nobody to ask, so agree.
      return true;
    }
    default:
      return smallCommand(plugin, name, record);
  }
};
