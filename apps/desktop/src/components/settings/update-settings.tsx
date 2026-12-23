import { Button } from "@repo/ui/button";
import { Switch } from "@repo/ui/switch";
import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink, RefreshCw, RotateCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ReleaseNotes } from "@/components/settings/release-notes";
import { SettingRow } from "@/components/settings/setting-row";
import { checkForUpdate } from "@/hooks/use-app-updater";
import { useTimeZone } from "@/hooks/use-time-zone";
import { click, switchOff, switchOn } from "@/lib/sounds";
import { formatInTimeZone } from "@/lib/time-zone";
import { restartToUpdate } from "@/lib/updates/update-runner";
import {
  downloadProgress,
  isChecking,
  isDownloading,
  readyVersion,
  useUpdateStore,
} from "@/lib/updates/update-store";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

/** The release date in words, or null when the text is not a date. */
const releaseDate = (
  date: string | undefined,
  timeZone: string
): string | null => {
  const parsed = date ? new Date(date) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) {
    return null;
  }
  return formatInTimeZone(parsed, timeZone, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
};

/**
 * The update that downloads in the background, then waits for a restart.
 * Shown while there is one; the restart button is the same action as the
 * "Update ready" prompt.
 */
function PendingUpdate() {
  const phase = useUpdateStore((s) => s.phase);
  const available = useUpdateStore((s) => s.available);
  const timeZone = useTimeZone();
  if (!available) {
    return null;
  }
  const ready = readyVersion(phase) !== null;
  const downloading = isDownloading(phase);
  const installing = phase.status === "installing";
  if (!(ready || downloading || installing)) {
    return null;
  }
  const progress = downloadProgress(phase);
  const released = releaseDate(available.date, timeZone);

  return (
    <div className="rounded-xl bg-[var(--bs-glass-solid)] p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-0.5">
          <p className="font-medium text-sm">
            {ready || installing
              ? `Backstage ${available.version} is ready`
              : `Downloading Backstage ${available.version}`}
          </p>
          <p className="text-muted-foreground text-xs">
            {ready || installing
              ? "Restart to update. Your work is saved first."
              : "The update downloads in the background. You can keep working."}
            {released ? ` Released ${released}.` : ""}
          </p>
        </div>
        {(ready || installing) && (
          <Button
            disabled={installing}
            onClick={() => {
              click();
              restartToUpdate();
            }}
            size="sm"
          >
            <RotateCw className="mr-2 size-4" />
            {installing ? "Restarting…" : "Restart to update"}
          </Button>
        )}
      </div>
      {downloading && (
        <div className="mt-3 space-y-1">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-primary/20">
            <div
              className="h-full bg-primary transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="text-muted-foreground text-xs">{progress}%</p>
        </div>
      )}
      {available.body && <ReleaseNotes body={available.body} />}
    </div>
  );
}

/** A beta, or a release from inside an ended update window: a download link. */
function ManualUpdateRow() {
  const manualUpdate = useUpdateStore((s) => s.manualUpdate);
  const timeZone = useTimeZone();
  if (!manualUpdate) {
    return null;
  }
  const released = releaseDate(manualUpdate.date, timeZone);
  return (
    <div className="rounded-xl bg-[var(--bs-glass-solid)] p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <p className="font-medium text-sm">
              Version {manualUpdate.version} is available
            </p>
            {manualUpdate.prerelease && (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary text-xs">
                Beta
              </span>
            )}
          </div>
          {released && (
            <p className="text-muted-foreground text-xs">Released {released}</p>
          )}
        </div>
        <Button
          onClick={() => {
            click();
            openUrl(manualUpdate.url);
          }}
          size="sm"
          variant="outline"
        >
          <ExternalLink className="mr-2 size-4" />
          View release
        </Button>
      </div>
      {manualUpdate.body && <ReleaseNotes body={manualUpdate.body} />}
    </div>
  );
}

/** Settings → Updates: the version row, the pending update and the switches. */
export function UpdateSettings() {
  const {
    autoCheckForUpdates,
    setAutoCheckForUpdates,
    betaUpdatesEnabled,
    setBetaUpdatesEnabled,
  } = useAppSettingsStore();
  const phase = useUpdateStore((s) => s.phase);
  const available = useUpdateStore((s) => s.available);
  const [currentVersion, setCurrentVersion] = useState<string | null>(null);
  const checking = isChecking(phase);
  const ready = readyVersion(phase);
  const downloading = isDownloading(phase);

  useEffect(() => {
    getVersion()
      .then(setCurrentVersion)
      .catch(() => undefined);
  }, []);

  const handleBetaToggle = useCallback(
    async (enabled: boolean) => {
      if (enabled) {
        switchOn();
      } else {
        switchOff();
      }
      // Persist first so checkForUpdate() reads the new channel, then re-check
      // immediately instead of waiting for the next launch's auto-check.
      await setBetaUpdatesEnabled(enabled);
      await checkForUpdate();
    },
    [setBetaUpdatesEnabled]
  );

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <p className="pl-2 font-medium text-muted-foreground text-xs">
          Version
        </p>
        <div className="space-y-2">
          <SettingRow
            description={
              currentVersion ? `Current version: ${currentVersion}` : undefined
            }
            title="Backstage"
          >
            <div className="flex items-center gap-2">
              {available && downloading && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary text-xs">
                  Downloading v{available.version}
                </span>
              )}
              {ready ? (
                // The restart button is on the update card right below.
                <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary text-xs">
                  v{ready} ready
                </span>
              ) : (
                <Button
                  disabled={checking || downloading}
                  onClick={() => {
                    click();
                    checkForUpdate({ manual: true });
                  }}
                  size="sm"
                  variant="ghost"
                >
                  <RefreshCw
                    className={`mr-2 size-4 ${checking ? "animate-spin" : ""}`}
                  />
                  {checking ? "Checking…" : "Check for updates"}
                </Button>
              )}
            </div>
          </SettingRow>
          <PendingUpdate />
          <ManualUpdateRow />
        </div>
      </div>

      <div className="space-y-4">
        <p className="pl-2 font-medium text-muted-foreground text-xs">
          Preferences
        </p>
        <div className="space-y-2">
          <SettingRow
            description="Check when the app starts and every few hours, and download updates in the background"
            title="Check for updates automatically"
          >
            <Switch
              checked={autoCheckForUpdates}
              onCheckedChange={(v) => {
                v ? switchOn() : switchOff();
                setAutoCheckForUpdates(v);
              }}
            />
          </SettingRow>
          <SettingRow
            description="Get early beta releases. These are pre-release builds and may be unstable."
            title="Receive beta updates"
          >
            <Switch
              checked={betaUpdatesEnabled}
              onCheckedChange={handleBetaToggle}
            />
          </SettingRow>
        </div>
      </div>
    </div>
  );
}
