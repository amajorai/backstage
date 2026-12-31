// Where an export goes: one file the user names, or a folder for several.
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { exists } from "@tauri-apps/plugin-fs";
import {
  fileInFolder,
  freeStem,
  pageFileName,
  safeFileStem,
} from "@/lib/export-file-name";
import type { ExportFormat, Size } from "@/lib/export-options";
import type { SourcePage } from "@/lib/export-source";
import { pickFolder } from "@/lib/pick-folder";

/** What every export of pages needs to know. */
export interface PageExport {
  /** Name of the design, for the file name. */
  name: string | undefined;
  /** The chosen resolution. */
  dims: Size;
  /** The pages to export, in page order. */
  pageIndices: number[];
  pages: SourcePage[];
  /** Canvas size of the design (layer units). */
  sourceSize: Size;
  /** Aborted when the user cancels the export. */
  signal: AbortSignal;
  watermark: boolean;
}

interface TargetOptions {
  format: ExportFormat;
  isSingleFile: boolean;
  label: string;
  name: string | undefined;
  /** The pages to export. */
  pageIndices: number[];
  /** Added to the name of a single file, such as "_page_2". */
  suffix?: string;
}

/** Writes the file of one page. */
type WritePage = (pageIndex: number, bytes: Uint8Array) => Promise<void>;

/** Whether the folder has none of these files yet. */
export async function areFree(
  folder: string,
  fileNames: readonly string[]
): Promise<boolean> {
  const found = await Promise.all(
    fileNames.map((fileName) => exists(fileInFolder(folder, fileName)))
  );
  return !found.includes(true);
}

/**
 * Writes the file of every kind of export (`export_write.rs`). With `replace`
 * the new file takes the place of the old one only when it is complete, so a
 * failed export leaves the old one as it was.
 */
const writeExport = (
  path: string,
  bytes: Uint8Array,
  replace: boolean
): Promise<void> =>
  invoke("write_export", bytes, {
    // A header holds plain ASCII only, and a file name can hold anything
    headers: {
      "x-target": new URLSearchParams({
        path,
        replace: String(replace),
      }).toString(),
    },
  });

/**
 * Writes a file into a picked folder. The folder dialog does not ask about
 * the files in it, so a file that came there since `areFree` looked is an
 * error, never replaced.
 */
export const writeNewFile = (
  folder: string,
  fileName: string,
  bytes: Uint8Array
): Promise<void> => writeExport(fileInFolder(folder, fileName), bytes, false);

/**
 * Asks where to save and returns what writes the files there; `null` when the
 * user closed the dialog.
 */
export async function askTarget({
  format,
  isSingleFile,
  label,
  name,
  pageIndices,
  suffix = "",
}: TargetOptions): Promise<WritePage | null> {
  if (isSingleFile) {
    const file = await save({
      defaultPath: `${safeFileStem(name)}${suffix}.${format}`,
      filters: [{ name: label, extensions: [format] }],
    });
    // The dialog has asked before it returns a file that exists
    return file ? (_, bytes) => writeExport(file, bytes, true) : null;
  }
  const folder = await pickFolder({ title: "Select Export Directory" });
  if (!folder) {
    return null;
  }
  // One name for all pages, so they stay together: "Name (2)_page_01.png"
  const stem = await freeStem(safeFileStem(name), (candidate) =>
    areFree(
      folder,
      pageIndices.map((i) => pageFileName(candidate, i, format))
    )
  );
  return (pageIndex, bytes) =>
    writeNewFile(folder, pageFileName(stem, pageIndex, format), bytes);
}
