// The open and save dialogs, played by the browser: "open" is a file input
// whose files are copied into the demo file system, and "save" points at the
// downloads folder, where a written file becomes a browser download.

import {
  baseName,
  DOWNLOADS_DIR,
  mimeOf,
  normalize,
  UPLOADS_DIR,
  writeFile,
} from "./vfs";

interface DialogFilter {
  extensions: string[];
  name: string;
}

interface DialogOptions {
  defaultPath?: string;
  directory?: boolean;
  filters?: DialogFilter[];
  multiple?: boolean;
}

const pickFiles = (options: DialogOptions): Promise<File[]> =>
  new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = Boolean(options.multiple);
    input.accept = (options.filters ?? [])
      .flatMap((filter) => filter.extensions)
      .filter((extension) => extension !== "*")
      .map((extension) => `.${extension}`)
      .join(",");
    input.addEventListener("change", () => resolve([...(input.files ?? [])]));
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });

let uploadCount = 0;

/** `open()` of the dialog plugin: a path, a list of paths, or null. */
export const openDialog = async (
  options: DialogOptions
): Promise<string | string[] | null> => {
  if (options.directory) {
    return DOWNLOADS_DIR;
  }
  const picked = await pickFiles(options);
  if (picked.length === 0) {
    return null;
  }
  const paths: string[] = [];
  for (const file of picked) {
    uploadCount += 1;
    const path = `${UPLOADS_DIR}/${uploadCount}/${file.name}`;
    writeFile(path, new Uint8Array(await file.arrayBuffer()));
    paths.push(path);
  }
  return options.multiple ? paths : paths[0];
};

/** `save()` of the dialog plugin: a path inside the downloads folder. */
export const saveDialog = (options: DialogOptions): string => {
  const name = baseName(normalize(options.defaultPath ?? "export"));
  return `${DOWNLOADS_DIR}/${name}`;
};

export const isDownload = (path: string): boolean =>
  normalize(path).startsWith(`${DOWNLOADS_DIR}/`);

/** Hands a file the app "saved to disk" to the browser as a download. */
export const offerDownload = (path: string, bytes: Uint8Array): void => {
  const url = URL.createObjectURL(
    new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mimeOf(path) })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = baseName(normalize(path));
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};
