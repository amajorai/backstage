// Writing a backup of everything, and deleting everything.
import { getVersion } from "@tauri-apps/api/app";
import { appDataDir, join } from "@tauri-apps/api/path";
import {
  exists,
  readDir,
  readFile,
  remove,
  writeFile,
} from "@tauri-apps/plugin-fs";
import { toast } from "@yusufceng1z/ding-react";
import JSZip from "jszip";
import {
  APP_DATA_DIRS,
  APP_DATA_FILES,
  DATA_SCHEMA_VERSIONS,
} from "@/lib/data-versions";
import { getDb, getSqliteSchemaVersion } from "@/lib/db";

interface BackupProgress {
  onPhase: (label: string) => void;
  onProgress: (percent: number) => void;
  /** The toast that shows how far the backup is. */
  toastId: string;
}

async function addDirToZip(
  zip: JSZip,
  dirPath: string,
  zipPrefix: string
): Promise<void> {
  const entries = await readDir(dirPath);
  for (const entry of entries) {
    if (!entry.name) {
      continue;
    }
    const fullPath = await join(dirPath, entry.name);
    const zipPath = `${zipPrefix}/${entry.name}`;
    if (entry.isDirectory) {
      await addDirToZip(zip, fullPath, zipPath);
    } else {
      // Pass Promise — JSZip resolves lazily during generateAsync so only
      // one file is in memory at a time instead of all files upfront.
      zip.file(zipPath, readFile(fullPath));
    }
  }
}

/** Writes the full backup to `savePath` and checks the written file. */
export async function writeBackup(
  savePath: string,
  { onPhase, onProgress, toastId }: BackupProgress
): Promise<void> {
  const db = await getDb();
  await db.execute("PRAGMA wal_checkpoint(TRUNCATE)");
  const appData = await appDataDir();
  const zip = new JSZip();

  const emitToast = (msg: string, progress?: number) => {
    toast.update(toastId, {
      description: msg,
      ...(progress !== undefined && { progress }),
    });
  };
  const setPhase = (label: string) => {
    onPhase(label);
    emitToast(label);
  };

  // Write manifest so future imports can check compatibility
  const appVersion = await getVersion();
  const sqliteVersion = await getSqliteSchemaVersion();
  const manifest = {
    schemaVersion: 1,
    appVersion,
    createdAt: new Date().toISOString(),
    dataSchemaVersions: {
      ...DATA_SCHEMA_VERSIONS,
      sqlite: sqliteVersion,
    },
  };
  zip.file("manifest.json", JSON.stringify(manifest, null, 2));

  setPhase("Backing up database…");
  for (const fname of APP_DATA_FILES) {
    try {
      zip.file(fname, await readFile(await join(appData, fname)));
    } catch {
      /* file may not exist */
    }
  }

  const dirLabels: Record<(typeof APP_DATA_DIRS)[number], string> = {
    thumbnails: "Backing up projects…",
    trash: "Backing up trash…",
    revisions: "Backing up revision history…",
    recovery: "Backing up recovery files…",
    "ai-projects": "Backing up AI projects…",
  };
  for (const dir of APP_DATA_DIRS) {
    const dirPath = await join(appData, dir);
    if (await exists(dirPath)) {
      setPhase(dirLabels[dir]);
      await addDirToZip(zip, dirPath, dir);
    }
  }

  setPhase("Compressing…");
  const zipData = await zip.generateAsync(
    {
      type: "uint8array",
      compression: "DEFLATE",
      compressionOptions: { level: 3 },
    },
    ({ percent, currentFile }) => {
      const p = Math.round(percent);
      onProgress(p);
      const name = currentFile?.split("/").pop() ?? "";
      emitToast(`${name ? `${name} · ` : ""}${p}%`, p / 100);
    }
  );

  setPhase("Saving…");
  await writeFile(savePath, zipData);

  // Verify the written file starts with PK local-file-header magic
  const verify = await readFile(savePath);
  if (
    verify.length < 4 ||
    verify[0] !== 0x50 ||
    verify[1] !== 0x4b ||
    verify[2] !== 0x03 ||
    verify[3] !== 0x04
  ) {
    throw new Error(
      `Export wrote ${verify.length} bytes but ZIP magic is wrong: ${Array.from(
        verify.subarray(0, 4)
      )
        .map((x) => x.toString(16).padStart(2, "0"))
        .join(" ")}`
    );
  }
  onProgress(100);
}

/** Deletes the database, the settings and every project folder. */
export async function deleteAppData(): Promise<void> {
  const appData = await appDataDir();
  // gallery.db-wal/shm are write-ahead-log files SQLite recreates; include
  // them in wipe so a stale WAL doesn't replay on the next launch.
  for (const fname of [...APP_DATA_FILES, "gallery.db-wal", "gallery.db-shm"]) {
    try {
      await remove(await join(appData, fname));
    } catch {
      /* may not exist */
    }
  }
  for (const dir of APP_DATA_DIRS) {
    try {
      const dirPath = await join(appData, dir);
      if (await exists(dirPath)) {
        await remove(dirPath, { recursive: true });
      }
    } catch {
      /* may not exist */
    }
  }
}
