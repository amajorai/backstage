// What the storage settings say about a backup: its size, what it is busy
// with and what it could not take along.

/** What `backup_size` returns, in bytes and before compression. */
export interface BackupSize {
  recordings: number;
  total: number;
}

/** What `export_backup` returns. */
export interface WrittenBackup {
  bytes: number;
  leftOut: { count: number; example: string | null };
}

const MB = 1024 * 1024;
const GB = 1024 * MB;

/** "850 MB" or "3.4 GB", in the units Windows Explorer uses. */
export const sizeText = (bytes: number): string => {
  if (bytes < MB) {
    return "less than 1 MB";
  }
  // From 1000 MB on in GB, so there is never a "1023 MB".
  return bytes < 1000 * MB
    ? `${Math.round(bytes / MB)} MB`
    : `${(bytes / GB).toFixed(1)} GB`;
};

/** What Export Full Backup saves, and what it leaves out on purpose. */
export const BACKUP_CONTENTS =
  "All projects, images, screen recordings, revision history, presets and settings. Capture settings, API keys and downloaded models are not included.";

/** The line under Export Full Backup, before the export starts. */
export const backupSizeText = ({ recordings, total }: BackupSize): string => {
  const size = `About ${sizeText(total)}`;
  return recordings >= MB
    ? `${size}, ${sizeText(recordings)} of it recordings.`
    : `${size}.`;
};

/** What the finished backup came to, with a note when it lacks something. */
export const writtenBackupText = ({
  bytes,
  leftOut: { count, example },
}: WrittenBackup): string => {
  const size = `Size: ${sizeText(bytes)}.`;
  if (count === 0) {
    return size;
  }
  if (count === 1) {
    const name = example ? `"${example}"` : "One item";
    return `${size} ${name} was left out because it cannot be restored.`;
  }
  const such = example ? `, such as "${example}",` : "";
  return `${size} ${count} items${such} were left out because they cannot be restored.`;
};

/** The top level files and folders of a backup, in the user's words. */
const SECTIONS: Record<string, string> = {
  "gallery.db": "database",
  "settings.json": "settings",
  "license.json": "settings",
  "presets.json": "presets",
  thumbnails: "projects",
  trash: "trash",
  revisions: "revision history",
  recovery: "recovery files",
  "ai-projects": "AI projects",
  "preset-images": "presets",
  recordings: "recordings",
};

/** What the file `name` of a backup belongs to. */
export const backupSection = (name: string): string =>
  SECTIONS[name.split("/")[0] ?? ""] ?? "data";
