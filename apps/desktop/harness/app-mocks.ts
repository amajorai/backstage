// Extra Tauri stand-ins for the whole-app harness page (app.html): settings
// and license stores, a tiny SQL fake with example rows, app data paths, folder
// listings and the recorder's native queries. Everything is in memory (saved
// presets also go to localStorage, to survive a reload); nothing
// here talks to a real backend. URL switches (all optional):
//   ?onboarding=0     show the onboarding flow
//   ?theme=light      start in the light theme (dark is the default)
//   ?data=empty       no images and no recordings
//   ?ffmpeg=missing   the recorder asks to download ffmpeg first
//   ?exportfail=1     the video export fails right after it starts
//   ?update=ready     an update downloads and asks to restart (update-mocks.ts)
//   ?reports=1         errors go to the local site, like in the app with
//                     Diagnostic Logging on (report-mocks.ts)
//   ?yt=...           YouTube sign-in and API states (channel-mocks.ts)

import { channelCommand, installChannelFetch } from "./channel-mocks";
import { updateCheckOn, updateCommand } from "./update-mocks";

installChannelFetch();

type Row = Record<string, unknown>;

const params = new URLSearchParams(window.location.search);
const emptyData = params.get("data") === "empty";

export const APP_DATA_DIR = "/appdata";

const DAY = 86_400_000;
const now = Date.now();

const thumbnailRows: Row[] = emptyData
  ? []
  : [
      ["img-0001", "Launch thumbnail, crimson", 1280, 720, null],
      ["img-0002", "Teal and gold A/B test", 1280, 720, "folder-1"],
      ["img-0003", "Test pattern", 1280, 720, null],
      [
        "img-0004",
        "Square cover for the podcast episode with a really long title",
        1080,
        1080,
        null,
      ],
      ["img-0005", "Colour bars", 1280, 720, null],
      ["img-0006", "Sunset orange", 1280, 720, "folder-2"],
    ].map(([id, name, canvasWidth, canvasHeight, folderId], index) => ({
      id,
      name,
      createdAt: now - (index + 1) * DAY,
      updatedAt: now - index * DAY * 0.5,
      canvasWidth,
      canvasHeight,
      folderId,
    }));

const folderRows: Row[] = emptyData
  ? []
  : [
      {
        id: "folder-1",
        name: "Experiments",
        createdAt: now - 9 * DAY,
        color: "#0ea5e9",
      },
      {
        id: "folder-2",
        name: "Client work",
        createdAt: now - 8 * DAY,
        color: null,
      },
    ];

const WHITESPACE = /\s+/g;
const USER_VERSION = /user_version/i;
const FROM_THUMBNAILS = /FROM thumbnails/i;
const FROM_FOLDERS = /FROM folders/i;
const COUNT_ALL = /COUNT\(\*\)/i;
const LAST_PATH_SEGMENT = /\/[^/]*$/;
const PATH_SEPARATOR = /[\\/]/;

const selectRows = (query: string): Row[] => {
  const sql = query.replace(WHITESPACE, " ");
  if (USER_VERSION.test(sql)) {
    return [{ user_version: 10 }];
  }
  if (FROM_THUMBNAILS.test(sql)) {
    return sql.includes("archivedAt IS NOT NULL") ? [] : thumbnailRows;
  }
  if (FROM_FOLDERS.test(sql)) {
    return folderRows;
  }
  if (COUNT_ALL.test(sql)) {
    return [{ count: 0, "COUNT(*)": 0 }];
  }
  // recordings come from the folder scan; trash, archive, revisions, YouTube
  // collections and AI projects start empty.
  return [];
};

const sqlCommand = (name: string, record: Row): unknown => {
  if (name === "load") {
    return String(record.db ?? "sqlite:gallery.db");
  }
  if (name === "execute") {
    return [1, 1];
  }
  if (name === "select") {
    return selectRows(String(record.query ?? ""));
  }
  return true;
};

// plugin-store: one in-memory map per store file, addressed by resource id.
const storeSeeds: Record<string, Row> = {
  "settings.json": {
    onboarding_completed: params.get("onboarding") !== "0",
    app_theme: params.get("theme") ?? "dark",
    sounds_enabled: false,
    persist_tabs: false,
    auto_check_for_updates: updateCheckOn,
    analytics_enabled: false,
    logging_enabled: false,
  },
};
const stores = new Map<number, Map<string, unknown>>();
const storeIds = new Map<string, number>();
// Store files kept in localStorage, so they survive a harness reload the way
// the real files survive a restart (saved presets).
const PERSISTED_STORE_FILES = new Set(["presets.json"]);
const persistedKey = (file: string) => `backstage-harness-store:${file}`;

const storeSeed = (file: string): Row => {
  if (PERSISTED_STORE_FILES.has(file)) {
    const saved = window.localStorage.getItem(persistedKey(file));
    return saved ? (JSON.parse(saved) as Row) : {};
  }
  return storeSeeds[file] ?? {};
};

const persistStore = (rid: unknown): void => {
  const file = [...storeIds].find(([, id]) => id === Number(rid))?.[0];
  if (file && PERSISTED_STORE_FILES.has(file)) {
    window.localStorage.setItem(
      persistedKey(file),
      JSON.stringify(Object.fromEntries(storeFor(rid)))
    );
  }
};

const storeFor = (rid: unknown): Map<string, unknown> => {
  const store = stores.get(Number(rid));
  if (!store) {
    throw new Error(`Unknown store ${String(rid)}`);
  }
  return store;
};

const storeCommand = (name: string, record: Row): unknown => {
  if (name === "load" || name === "get_store") {
    const file = String(record.path ?? "store.json");
    let rid = storeIds.get(file);
    if (rid === undefined) {
      rid = storeIds.size + 100;
      storeIds.set(file, rid);
      stores.set(rid, new Map(Object.entries(storeSeed(file))));
    }
    return rid;
  }
  const store = storeFor(record.rid);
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
    case "save":
      persistStore(record.rid);
      return null;
    default:
      return null;
  }
};

const fsInfo = async (
  filePath: string
): Promise<{
  exists: boolean;
  isDirectory?: boolean;
  size?: number;
  mtime?: number;
}> => {
  const response = await fetch(
    `/__harness/fs/stat?path=${encodeURIComponent(filePath)}`
  );
  return (await response.json()) as { exists: boolean };
};

const readDir = async (filePath: string): Promise<unknown> => {
  const response = await fetch(
    `/__harness/fs/readdir?path=${encodeURIComponent(filePath)}`
  );
  if (!response.ok) {
    throw new Error(`No such directory: ${filePath}`);
  }
  return await response.json();
};

const readBytes = async (filePath: string): Promise<ArrayBuffer> => {
  const response = await fetch(filePath);
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || type.includes("text/html")) {
    throw new Error(`No such file: ${filePath}`);
  }
  return await response.arrayBuffer();
};

const displays = [
  {
    id: "display-1",
    name: "Built-in display",
    x: 0,
    y: 0,
    width: 2560,
    height: 1600,
    scaleFactor: 2,
    isPrimary: true,
  },
  {
    id: "display-2",
    name: "DELL U2723QE",
    x: 2560,
    y: 0,
    width: 3840,
    height: 2160,
    scaleFactor: 1.5,
    isPrimary: false,
  },
];

const windows = [
  {
    id: "w1",
    title: "Backstage",
    appName: "Backstage",
    x: 100,
    y: 80,
    width: 1440,
    height: 900,
    displayId: "display-1",
  },
  {
    id: "w2",
    title: "Quarterly planning - Google Docs - Google Chrome",
    appName: "Google Chrome",
    x: 200,
    y: 120,
    width: 1600,
    height: 1000,
    displayId: "display-1",
  },
  {
    id: "w3",
    title: "Terminal",
    appName: "Windows Terminal",
    x: 2700,
    y: 200,
    width: 1200,
    height: 800,
    displayId: "display-2",
  },
];

type Answer = { value: unknown } | undefined;

const value = (v: unknown): Answer => ({ value: v });

/** plugin:path and plugin:fs: paths, and files served by the harness server. */
const fileCommand = async (cmd: string, record: Row): Promise<Answer> => {
  switch (cmd) {
    case "plugin:path|resolve_directory":
      return value(APP_DATA_DIR);
    case "plugin:path|basename": {
      const parts = String(record.path).split("/").filter(Boolean);
      return value(parts.at(-1) ?? "");
    }
    case "plugin:path|dirname":
      return value(String(record.path).replace(LAST_PATH_SEGMENT, "") || "/");
    case "plugin:path|extname":
      return value(String(record.path).split(".").at(-1) ?? "");
    case "plugin:path|normalize":
    case "plugin:path|resolve":
      return value(
        String(record.path ?? (record.paths as string[])?.join("/"))
      );
    case "plugin:fs|exists":
      // Not found here: the base handler still checks in-memory writes.
      return (await fsInfo(String(record.path))).exists
        ? value(true)
        : undefined;
    case "plugin:fs|stat":
    case "plugin:fs|lstat": {
      const info = await fsInfo(String(record.path));
      if (!info.exists) {
        throw new Error(`No such file: ${String(record.path)}`);
      }
      return value({
        isFile: !info.isDirectory,
        isDirectory: Boolean(info.isDirectory),
        isSymlink: false,
        size: info.size ?? 0,
        mtime: info.mtime ?? now,
        atime: info.mtime ?? now,
        birthtime: info.mtime ?? now,
        readonly: false,
      });
    }
    case "plugin:fs|read_dir":
      return value(
        emptyData && String(record.path).includes("/recordings")
          ? []
          : await readDir(String(record.path))
      );
    case "plugin:fs|read_file":
      return value(await readBytes(String(record.path)));
    case "plugin:fs|write_file":
    case "write_export": {
      // Keep the bytes the app wrote (exports), so a check can open them
      const bytes = record as unknown;
      if (bytes instanceof Uint8Array) {
        const store = window as unknown as { __harnessWrites?: Uint8Array[] };
        store.__harnessWrites ??= [];
        store.__harnessWrites.push(bytes);
      }
      return value(null);
    }
    case "plugin:fs|mkdir":
    case "plugin:fs|remove":
    case "plugin:fs|copy_file":
      return value(null);
    default:
      return undefined;
  }
};

/** The app, window, dialog and recorder commands, answered from memory. */
const nativeCommand = (cmd: string, record: Row): Answer => {
  switch (cmd) {
    case "plugin:app|version":
      return value("2.0.27");
    case "plugin:app|name":
      return value("Backstage");
    case "plugin:app|tauri_version":
      return value("2.4.0");
    case "plugin:autostart|is_enabled":
      return value(false);
    case "plugin:window|is_maximized":
    case "plugin:window|is_fullscreen":
    case "plugin:window|is_minimized":
      return value(false);
    case "plugin:window|scale_factor":
      return value(1);
    case "plugin:window|inner_size":
    case "plugin:window|outer_size":
      return value({ width: window.innerWidth, height: window.innerHeight });
    case "plugin:window|inner_position":
    case "plugin:window|outer_position":
      return value({ x: 0, y: 0 });
    case "plugin:dialog|save": {
      const options = (record.options ?? {}) as { defaultPath?: string };
      const name = (options.defaultPath ?? "export.mp4")
        .split(PATH_SEPARATOR)
        .at(-1);
      return value(`C:/Users/you/Videos/${name}`);
    }
    case "migrate_app_data":
    case "is_bria_available":
    case "local_embeddings_available":
    case "secure_storage_exists":
      return value(false);
    case "secure_storage_retrieve":
      return value(null);
    case "backup_size":
      return value({ total: 3_400_000_000, recordings: 3_100_000_000 });
    case "export_backup":
      return value({
        bytes: 3_300_000_000,
        leftOut: { count: 0, example: null },
      });
    case "studio_ffmpeg_status":
      return value(
        params.get("ffmpeg") === "missing"
          ? { state: "missing" }
          : {
              state: "ready",
              version: "7.1",
              source: "managed",
              path: "/bin/ffmpeg",
            }
      );
    case "studio_capture_capabilities":
      return value({
        screen: true,
        window: true,
        region: true,
        systemAudio: true,
        permission: "granted",
      });
    case "studio_list_displays":
      return value(displays);
    case "studio_list_windows":
      return value(windows);
    case "studio_recover_recordings":
      return value([]);
    case "studio_recording_status":
      return value({ phase: "idle", elapsedMs: 0, droppedFrames: 0 });
    case "studio_export_start":
      if (params.get("exportfail") === "1") {
        throw new Error(
          "ffmpeg exited with code 1: Could not write the output file. The disk may be full."
        );
      }
      return undefined;
    default:
      return undefined;
  }
};

/** Commands the whole-app page answers; undefined means "not mine". */
export const appCommand = async (cmd: string, record: Row): Promise<Answer> => {
  const channel = channelCommand(cmd, record);
  if (channel) {
    return channel;
  }
  if (cmd.startsWith("plugin:store|")) {
    return value(storeCommand(cmd.slice("plugin:store|".length), record));
  }
  if (cmd.startsWith("plugin:sql|")) {
    return value(sqlCommand(cmd.slice("plugin:sql|".length), record));
  }
  if (
    cmd === "write_export" ||
    cmd.startsWith("plugin:path|") ||
    cmd.startsWith("plugin:fs|")
  ) {
    return await fileCommand(cmd, record);
  }
  return (await updateCommand(cmd, record)) ?? nativeCommand(cmd, record);
};
