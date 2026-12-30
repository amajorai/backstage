// Where an export goes: one file the user names, or a folder for several.
import { save } from "@tauri-apps/plugin-dialog";
import { pagePath, safeFileStem } from "@/lib/export-file-name";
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
  /** Added to the name of a single file, such as "_page_2". */
  suffix?: string;
}

/** Asks where to save; `null` when the user closed the dialog. */
export async function askTarget({
  format,
  isSingleFile,
  label,
  name,
  suffix = "",
}: TargetOptions): Promise<((pageIndex: number) => string) | null> {
  if (isSingleFile) {
    const file = await save({
      defaultPath: `${safeFileStem(name)}${suffix}.${format}`,
      filters: [{ name: label, extensions: [format] }],
    });
    return file ? () => file : null;
  }
  const folder = await pickFolder({ title: "Select Export Directory" });
  return folder
    ? (pageIndex) => pagePath(folder, name, pageIndex, format)
    : null;
}
