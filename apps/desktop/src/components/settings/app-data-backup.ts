// Writing a backup of everything, checking one before a restore, and deleting
// everything. The ZIP file itself is written and read in Rust
// (`src-tauri/src/backup.rs`), which also decides what a backup holds.
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { toast } from "@yusufceng1z/ding-react";
import { backupSection, type WrittenBackup } from "@/lib/backup-texts";
import { DATA_SCHEMA_VERSIONS } from "@/lib/data-versions";
import { getSqliteSchemaVersion } from "@/lib/db";

interface BackupProgress {
  onPhase: (label: string) => void;
  onProgress: (percent: number) => void;
  /** The toast that shows how far the backup is. */
  toastId: string;
}

const ZIP_EXTENSION = /\.zip$/i;

/**
 * Writes the full backup to `pickedPath`, the file from the save dialog. When
 * it fails, a file that was there before is unchanged.
 */
export async function writeBackup(
  pickedPath: string,
  { onPhase, onProgress, toastId }: BackupProgress
): Promise<WrittenBackup> {
  // Not every system's save dialog adds the extension.
  const savePath = ZIP_EXTENSION.test(pickedPath)
    ? pickedPath
    : `${pickedPath}.zip`;

  // The restore checks these versions first, see `checkBackupVersions`.
  const manifest = {
    schemaVersion: 1,
    appVersion: await getVersion(),
    createdAt: new Date().toISOString(),
    dataSchemaVersions: {
      ...DATA_SCHEMA_VERSIONS,
      sqlite: await getSqliteSchemaVersion(),
    },
  };

  const unlisten = await listen<{ pct: number; name: string }>(
    "export-progress",
    ({ payload: { pct, name } }) => {
      onProgress(pct);
      // No name: all files are in, and the finished ZIP file is checked.
      onPhase(name ? `Backing up ${backupSection(name)}…` : "Checking…");
      toast.update(toastId, {
        description: name
          ? `${name.split("/").pop()} · ${pct}%`
          : "Checking the backup…",
        progress: pct / 100,
      });
    }
  );
  try {
    return await invoke<WrittenBackup>("export_backup", { manifest, savePath });
  } finally {
    unlisten();
  }
}

/**
 * Read manifest from the ZIP to verify schema compatibility before touching the DB.
 * - Missing manifest is OK (legacy backups from before manifest support).
 * - Present but malformed → abort (don't risk corrupting current data).
 * - Present and any data schema version exceeds what this app supports → abort.
 */
export async function checkBackupVersions(zipPath: string): Promise<void> {
  const manifest = await invoke<{
    dataSchemaVersions?: Record<string, number>;
  } | null>("backup_manifest", { zipPath });
  if (!manifest) {
    return;
  }
  const backupVersions = manifest.dataSchemaVersions ?? {};
  const currentSqliteVersion = await getSqliteSchemaVersion();
  const currentVersions: Record<string, number> = {
    ...DATA_SCHEMA_VERSIONS,
    sqlite: currentSqliteVersion,
  };
  for (const [key, backupVer] of Object.entries(backupVersions)) {
    const currentVer = currentVersions[key];
    if (currentVer === undefined) {
      // Backup carries a versioned surface this app doesn't know about
      // → newer app made the backup. Refuse to restore.
      throw new Error(
        `This backup contains data type "${key}" (v${backupVer}) that this version of the app doesn't recognise. Please update the app before restoring this backup.`
      );
    }
    if (backupVer > currentVer) {
      throw new Error(
        `This backup requires ${key} schema v${backupVer} but you are running v${currentVer}. Please update the app before restoring this backup.`
      );
    }
  }
}

/**
 * Deletes the projects, the settings and the license. The database must be
 * closed. Rust does it, because the settings are also in its memory and would
 * be written again when the app restarts.
 */
export async function deleteAppData(): Promise<void> {
  await invoke("wipe_app_data");
}
