// The demo's file system. It lives in memory and is gone on reload. A file is
// either bytes the app wrote, or a seed file that stays on the web server
// until something reads it (so a seed video streams instead of downloading).

export const APP_DATA_DIR = "/appdata";
export const APP_CACHE_DIR = "/appcache";
/** Where the save dialog points; a file written here is offered as a download. */
export const DOWNLOADS_DIR = "/downloads";
/** Where files picked in the open dialog land. */
export const UPLOADS_DIR = "/uploads";

type Entry =
  | { bytes: Uint8Array; blobUrl?: string }
  | {
      url: string;
      size: number;
      /** A download that began before the first read; null when it failed. */
      early?: Promise<Uint8Array | null>;
    };

export interface DirEntry {
  isDirectory: boolean;
  isFile: boolean;
  isSymlink: boolean;
  name: string;
}

const files = new Map<string, Entry>();
const dirs = new Set<string>(["/"]);

const MIME: Record<string, string> = {
  gif: "image/gif",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  json: "application/json",
  m4a: "audio/mp4",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  mp4: "video/mp4",
  pdf: "application/pdf",
  png: "image/png",
  svg: "image/svg+xml",
  wav: "audio/wav",
  webm: "video/webm",
  webp: "image/webp",
  zip: "application/zip",
};

export const mimeOf = (path: string): string =>
  MIME[path.split(".").at(-1)?.toLowerCase() ?? ""] ??
  "application/octet-stream";

/** Forward slashes, no doubles, no trailing slash, "." and ".." resolved. */
export const normalize = (raw: string): string => {
  const parts: string[] = [];
  for (const part of raw.replaceAll("\\", "/").split("/")) {
    if (part === "..") {
      parts.pop();
    } else if (part !== "" && part !== ".") {
      parts.push(part);
    }
  }
  return `/${parts.join("/")}`;
};

export const parentOf = (path: string): string =>
  path.slice(0, path.lastIndexOf("/")) || "/";

export const baseName = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1);

const isInside = (path: string, dir: string): boolean =>
  path === dir || path.startsWith(dir === "/" ? "/" : `${dir}/`);

const addDirs = (dir: string): void => {
  let current = dir;
  while (!dirs.has(current)) {
    dirs.add(current);
    current = parentOf(current);
  }
};

const dropBlob = (entry: Entry | undefined): void => {
  if (entry && "bytes" in entry && entry.blobUrl) {
    URL.revokeObjectURL(entry.blobUrl);
  }
};

const missing = (path: string): Error =>
  new Error(`No such file or directory: ${path}`);

/** Registers a seed file that is fetched from `url` when it is first read. */
export const addSeedFile = (raw: string, url: string, size: number): void => {
  const path = normalize(raw);
  addDirs(parentOf(path));
  files.set(path, { url, size });
};

const download = async (url: string): Promise<Uint8Array | null> => {
  const response = await fetch(url);
  return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
};

/**
 * Starts the download of a seed file that the app is about to read. Reading
 * it waits for this download, or tries again when it failed. Never rejects.
 */
export const fetchSeedFileEarly = async (raw: string): Promise<void> => {
  const entry = files.get(normalize(raw));
  if (entry && "url" in entry) {
    entry.early ??= download(entry.url).catch(() => null);
    await entry.early;
  }
};

export const exists = (raw: string): boolean => {
  const path = normalize(raw);
  return files.has(path) || dirs.has(path);
};

export const mkdir = (raw: string): void => {
  addDirs(normalize(raw));
};

export const readFile = async (raw: string): Promise<Uint8Array> => {
  const path = normalize(raw);
  const entry = files.get(path);
  if (!entry) {
    throw missing(path);
  }
  if ("bytes" in entry) {
    return entry.bytes;
  }
  const bytes = (await entry.early) ?? (await download(entry.url));
  if (!bytes) {
    throw missing(path);
  }
  return bytes;
};

export const writeFile = (raw: string, data: Uint8Array): void => {
  const path = normalize(raw);
  dropBlob(files.get(path));
  addDirs(parentOf(path));
  files.set(path, { bytes: new Uint8Array(data) });
};

export const remove = (raw: string): void => {
  const path = normalize(raw);
  const file = files.get(path);
  if (file) {
    dropBlob(file);
    files.delete(path);
    return;
  }
  if (!dirs.has(path)) {
    throw missing(path);
  }
  for (const key of [...files.keys()]) {
    if (isInside(key, path)) {
      dropBlob(files.get(key));
      files.delete(key);
    }
  }
  for (const dir of [...dirs]) {
    if (dir !== "/" && isInside(dir, path)) {
      dirs.delete(dir);
    }
  }
};

export const rename = (rawFrom: string, rawTo: string): void => {
  const from = normalize(rawFrom);
  const to = normalize(rawTo);
  const file = files.get(from);
  if (file) {
    dropBlob(files.get(to));
    files.delete(from);
    addDirs(parentOf(to));
    files.set(to, file);
    return;
  }
  if (!dirs.has(from)) {
    throw missing(from);
  }
  for (const key of [...files.keys()]) {
    if (isInside(key, from)) {
      const entry = files.get(key) as Entry;
      files.delete(key);
      files.set(to + key.slice(from.length), entry);
    }
  }
  for (const dir of [...dirs]) {
    if (isInside(dir, from)) {
      dirs.delete(dir);
      addDirs(to + dir.slice(from.length));
    }
  }
};

export const copyFile = (rawFrom: string, rawTo: string): void => {
  const from = normalize(rawFrom);
  const to = normalize(rawTo);
  const file = files.get(from);
  if (!file) {
    throw missing(from);
  }
  addDirs(parentOf(to));
  files.set(to, "bytes" in file ? { bytes: file.bytes } : { ...file });
};

export const readDir = (raw: string): DirEntry[] => {
  const path = normalize(raw);
  if (!dirs.has(path)) {
    throw missing(path);
  }
  const entries: DirEntry[] = [];
  for (const dir of dirs) {
    if (dir !== path && parentOf(dir) === path) {
      entries.push({
        name: baseName(dir),
        isDirectory: true,
        isFile: false,
        isSymlink: false,
      });
    }
  }
  for (const file of files.keys()) {
    if (parentOf(file) === path) {
      entries.push({
        name: baseName(file),
        isDirectory: false,
        isFile: true,
        isSymlink: false,
      });
    }
  }
  return entries.sort((a, b) => (a.name < b.name ? -1 : 1));
};

const sizeOfEntry = (entry: Entry): number =>
  "bytes" in entry ? entry.bytes.byteLength : entry.size;

/** Size of a file, or of everything inside a folder. */
export const sizeOf = (raw: string): number => {
  const path = normalize(raw);
  const file = files.get(path);
  if (file) {
    return sizeOfEntry(file);
  }
  if (!dirs.has(path)) {
    throw missing(path);
  }
  let total = 0;
  for (const [key, entry] of files) {
    if (isInside(key, path)) {
      total += sizeOfEntry(entry);
    }
  }
  return total;
};

export const stat = (raw: string) => {
  const path = normalize(raw);
  const file = files.get(path);
  if (!(file || dirs.has(path))) {
    throw missing(path);
  }
  const now = Date.now();
  return {
    isFile: Boolean(file),
    isDirectory: !file,
    isSymlink: false,
    size: file ? sizeOfEntry(file) : 0,
    mtime: now,
    atime: now,
    birthtime: now,
    readonly: false,
  };
};

/** A URL an `<img>` or `<video>` can load, in place of Tauri's asset protocol. */
export const urlFor = (raw: string): string => {
  const path = normalize(raw);
  const entry = files.get(path);
  if (!entry) {
    return raw;
  }
  if ("url" in entry) {
    return entry.url;
  }
  entry.blobUrl ??= URL.createObjectURL(
    new Blob([entry.bytes as Uint8Array<ArrayBuffer>], { type: mimeOf(path) })
  );
  return entry.blobUrl;
};

/** Every file with its size, for saving a new seed in dev. */
export const allFiles = (): [string, number][] =>
  [...files].map(([path, entry]) => [path, sizeOfEntry(entry)]);
