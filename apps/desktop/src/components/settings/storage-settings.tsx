// Storage: backup, restore and clearing the app data.
import { Button } from "@repo/ui/button";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  open as openDialog,
  save as saveDialog,
} from "@tauri-apps/plugin-dialog";
import { relaunch } from "@tauri-apps/plugin-process";
import { toast } from "@yusufceng1z/ding-react";
import { Download, Loader2, RefreshCw, Trash2, Upload } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  deleteAppData,
  writeBackup,
} from "@/components/settings/app-data-backup";
import { formatBytes } from "@/components/settings/bria-model-row";
import { SettingRow } from "@/components/settings/setting-row";
import { DATA_SCHEMA_VERSIONS } from "@/lib/data-versions";
import { closeDb, getDb, getSqliteSchemaVersion } from "@/lib/db";
import {
  click as playClick,
  delete_ as playDelete,
  download as playDownload,
} from "@/lib/sounds";
import { useRunningJob } from "@/lib/updates/running-jobs";

// Backup export and restore each keep one toast and update it in place.
const EXPORT_TOAST_ID = "export-backup";
const IMPORT_TOAST_ID = "import-backup";

/**
 * Read manifest from the ZIP to verify schema compatibility before touching the DB.
 * - Missing manifest is OK (legacy backups from before manifest support).
 * - Present but malformed → abort (don't risk corrupting current data).
 * - Present and any data schema version exceeds what this app supports → abort.
 */
async function checkBackupVersions(zipPath: string): Promise<void> {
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

function storageLabel(size: number | null): string {
  if (size === null) {
    return "Calculating…";
  }
  return size === 0 ? "0 MB" : formatBytes(size);
}

export function StorageSettings({
  onTransferChange,
}: {
  onTransferChange: (active: boolean) => void;
}) {
  const [isPurging, setIsPurging] = useState(false);
  const [storageSize, setStorageSize] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportPhase, setExportPhase] = useState("Preparing…");
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importPhase, setImportPhase] = useState("Reading…");
  const [regenerating, setRegenerating] = useState(false);
  const [regenerateProgress, setRegenerateProgress] = useState("");
  const [isWiping, setIsWiping] = useState(false);
  useRunningJob(exporting, "A backup export");
  useRunningJob(importing, "A backup import");
  useRunningJob(regenerating, "A preview rebuild");
  useRunningJob(isPurging, "A storage cleanup");
  useRunningJob(isWiping, "Deleting all data");

  useEffect(() => {
    onTransferChange(exporting || importing);
  }, [exporting, importing, onTransferChange]);

  const loadSize = useCallback(async () => {
    const { getRevisionStorageSize } = await import("@/lib/revision-storage");
    const size = await getRevisionStorageSize();
    setStorageSize(size);
  }, []);

  useEffect(() => {
    loadSize();
  }, [loadSize]);

  const handlePurge = async () => {
    setIsPurging(true);
    try {
      const { purgeAllRevisions } = await import(
        "@/stores/use-revision-store"
      ).then((m) => m.useRevisionStore.getState());
      await purgeAllRevisions();
      setStorageSize(0);
      toast.success("All revision history deleted");
    } catch {
      toast.error("Failed to purge revision history");
    } finally {
      setIsPurging(false);
    }
  };

  const handleRegeneratePreviews = useCallback(async () => {
    setRegenerating(true);
    setRegenerateProgress("Loading…");
    try {
      const { regeneratePreviewFromFull } = await import(
        "@/lib/thumbnail-storage"
      );
      const { useGalleryStore } = await import("@/stores/use-gallery-store");
      const { thumbnails, previewCache } = useGalleryStore.getState();
      const missing = thumbnails.filter((t) => !previewCache.has(t.id));
      let done = 0;
      for (const t of missing) {
        setRegenerateProgress(`${done}/${missing.length}`);
        const url = await regeneratePreviewFromFull(t.id);
        if (url) {
          useGalleryStore.setState((s) => ({
            previewCache: new Map(s.previewCache).set(t.id, url),
          }));
        }
        done++;
      }
      setRegenerateProgress("");
      toast.success(`Regenerated ${done} preview${done === 1 ? "" : "s"}`);
    } catch (err) {
      toast.error(`Failed: ${err}`);
    } finally {
      setRegenerating(false);
      setRegenerateProgress("");
    }
  }, []);

  const handleExport = useCallback(async () => {
    const savePath = await saveDialog({
      defaultPath: `backstage-backup-${new Date().toISOString().split("T")[0]}.zip`,
      filters: [{ name: "ZIP Archive", extensions: ["zip"] }],
    });
    if (!savePath) {
      return;
    }

    setExporting(true);
    setExportProgress(0);
    setExportPhase("Preparing…");
    try {
      toast.loading("Exporting backup…", {
        id: EXPORT_TOAST_ID,
        description: "Preparing…",
      });
      await writeBackup(savePath, {
        onPhase: setExportPhase,
        onProgress: setExportProgress,
        toastId: EXPORT_TOAST_ID,
      });
      toast.success("Full backup exported", { id: EXPORT_TOAST_ID });
    } catch (err) {
      toast.error(`Export failed: ${err}`, { id: EXPORT_TOAST_ID });
    } finally {
      setExporting(false);
      setExportProgress(0);
    }
  }, []);

  const handleConfirmImport = useCallback(async (zipPath: string) => {
    setImporting(true);
    setImportProgress(0);
    setImportPhase("Extracting…");
    let succeeded = false;

    const emitToast = (msg: string, progress?: number) => {
      toast.update(IMPORT_TOAST_ID, {
        description: msg,
        ...(progress !== undefined && { progress }),
      });
    };
    const setPhase = (label: string) => {
      setImportPhase(label);
      emitToast(label);
    };

    toast.loading("Restoring backup…", {
      id: IMPORT_TOAST_ID,
      description: "Extracting…",
    });

    // Wire up Tauri event → UI progress before invoking Rust
    const unlisten = await listen<{ pct: number; name: string }>(
      "import-progress",
      (event) => {
        const { pct, name } = event.payload;
        setImportProgress(pct);
        const section = name.split("/")[0];
        setPhase(`Restoring ${section}…`);
        emitToast(`${name.split("/").pop()} · ${pct}%`, pct / 100);
      }
    );

    try {
      setPhase("Checking backup compatibility…");
      await checkBackupVersions(zipPath);

      setPhase("Extracting backup…");
      // Checkpoint the WAL into the main DB file before closing so no stale
      // WAL pages are left on disk to corrupt the restored database on reopen.
      try {
        const db = await getDb();
        await db.execute("PRAGMA wal_checkpoint(TRUNCATE)");
      } catch {
        // Non-fatal — best effort; the Rust side also cleans up WAL after extract.
      }
      await closeDb();
      await invoke("import_backup", { zipPath });
      unlisten();
      toast.success("Backup restored. Restarting…", { id: IMPORT_TOAST_ID });
      succeeded = true;
    } catch (err) {
      unlisten();
      toast.error("Import failed", {
        id: IMPORT_TOAST_ID,
        description: String(err),
        duration: 0,
      });
    } finally {
      // Keep UI locked on success so nothing re-activates DB queries during
      // the restart window. Only re-enable on failure.
      if (!succeeded) {
        setImporting(false);
        setImportProgress(0);
      }
    }

    if (succeeded) {
      setTimeout(async () => {
        try {
          await relaunch();
        } catch (err) {
          setImporting(false);
          setImportProgress(0);
          toast.error("Restart failed. Please relaunch manually", {
            description: String(err),
            duration: 0,
          });
        }
      }, 1500);
    }
  }, []);

  const handlePickImport = useCallback(async () => {
    const filePath = await openDialog({
      multiple: false,
      filters: [{ name: "ZIP Archive", extensions: ["zip"] }],
    });
    if (!filePath) {
      return;
    }
    const zipPath = filePath as string;
    toast.warning("Replace all current data?", {
      description:
        "This will overwrite all your projects and settings. The app will restart automatically. This cannot be undone.",
      duration: 0,
      action: {
        label: "Yes, restore backup",
        onClick: () => {
          handleConfirmImport(zipPath);
        },
      },
    });
  }, [handleConfirmImport]);

  const handleConfirmWipe = useCallback(async () => {
    setIsWiping(true);
    try {
      await closeDb();
      await deleteAppData();
      toast.success("Workspace wiped. Restarting…");
      await relaunch();
    } catch (err) {
      toast.error(`Wipe failed: ${err}`);
      setIsWiping(false);
    }
  }, []);

  const busy = exporting || importing;

  const sizeLabel = storageLabel(storageSize);

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <p className="pl-2 font-medium text-muted-foreground text-xs">
          Backup &amp; Restore
        </p>
        <div className="space-y-2">
          <SettingRow
            description="All projects, images, revision history, and settings."
            title="Export Full Backup"
          >
            <Button
              className="relative overflow-hidden"
              disabled={busy}
              onClick={() => {
                playDownload();
                handleExport();
              }}
              size="sm"
            >
              {exporting && (
                <span
                  className="absolute inset-0 bg-primary/20 transition-[width] duration-200"
                  style={{ width: `${exportProgress}%` }}
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                {exporting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Download className="size-4" />
                )}
                {exporting ? (
                  <>
                    <span>{exportPhase}</span>
                    {exportProgress > 0 && (
                      <span className="shrink-0">{exportProgress}%</span>
                    )}
                  </>
                ) : (
                  "Export"
                )}
              </span>
            </Button>
          </SettingRow>
          <SettingRow
            description="Replaces your projects, images, revision history, trash, AI projects, settings and license with the ones in a backup ZIP. API keys saved on this computer stay as they are."
            title="Import Backup"
          >
            <Button
              className="relative overflow-hidden"
              disabled={busy}
              onClick={() => {
                playClick();
                handlePickImport();
              }}
              size="sm"
            >
              {importing && (
                <span
                  className="absolute inset-0 bg-primary/20 transition-[width] duration-200"
                  style={{ width: `${importProgress}%` }}
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                {importing ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Upload className="size-4" />
                )}
                {importing ? (
                  <>
                    <span>{importPhase}</span>
                    {importProgress > 0 && (
                      <span className="shrink-0">{importProgress}%</span>
                    )}
                  </>
                ) : (
                  "Import"
                )}
              </span>
            </Button>
          </SettingRow>
        </div>
      </div>

      <div className="space-y-4">
        <p className="pl-2 font-medium text-muted-foreground text-xs">
          Maintenance
        </p>
        <div>
          <SettingRow
            description="Regenerate preview images for items missing thumbnails."
            title="Regenerate Previews"
          >
            <Button
              disabled={regenerating || busy}
              onClick={() => {
                playClick();
                handleRegeneratePreviews();
              }}
              size="sm"
              variant="default"
            >
              {regenerating ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  {regenerateProgress || "Regenerating…"}
                </>
              ) : (
                <>
                  <RefreshCw className="mr-2 size-4" />
                  Regenerate
                </>
              )}
            </Button>
          </SettingRow>
        </div>
      </div>

      <div className="space-y-4">
        <p className="pl-2 font-medium text-muted-foreground text-xs">
          Danger Zone
        </p>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between rounded-xl bg-destructive/10 px-4 py-2.5">
            <div className="flex-1 pr-4">
              <p className="font-medium text-sm">Purge Revision History</p>
              <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
                Remove all saved revision checkpoints to free up disk space.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                disabled={isPurging || storageSize === 0 || busy}
                onClick={() => {
                  playDelete();
                  handlePurge();
                }}
                size="sm"
                variant="destructive"
              >
                <Trash2 className="mr-2 size-4" />
                {isPurging ? "Purging…" : `Purge ${sizeLabel}`}
              </Button>
            </div>
          </div>
          <div className="flex items-center justify-between rounded-xl bg-destructive/10 px-4 py-2.5">
            <div className="flex-1 pr-4">
              <p className="font-medium text-sm">Delete Workspace</p>
              <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
                Permanently delete all projects, images, settings, and revision
                history. This cannot be undone.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                disabled={isWiping || busy}
                onClick={() => {
                  toast.warning("Delete everything permanently?", {
                    description:
                      "All projects, images, thumbnails, revision history, and settings will be wiped. The app will restart. This cannot be undone.",
                    duration: 0,
                    action: {
                      label: "Yes, delete everything",
                      onClick: () => {
                        handleConfirmWipe();
                      },
                    },
                  });
                }}
                size="sm"
                variant="destructive"
              >
                <Trash2 className="mr-2 size-4" />
                {isWiping ? "Wiping…" : "Wipe"}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
