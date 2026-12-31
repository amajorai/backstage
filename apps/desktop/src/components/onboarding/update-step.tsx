import { Button } from "@repo/ui/button";
import { Switch } from "@repo/ui/switch";
import { Loader2, RefreshCw, RotateCw } from "lucide-react";
import { useEffect, useState } from "react";
import { checkForUpdate } from "@/hooks/use-app-updater";
import { download as downloadSound } from "@/lib/sounds";
import type { UpdateState } from "@/lib/updates/update-machine";
import { restartToUpdate } from "@/lib/updates/update-runner";
import {
  downloadProgress,
  isChecking,
  isDownloading,
  readyVersion,
  useUpdateStore,
} from "@/lib/updates/update-store";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

/** The step's headline and line under it for the update flow's state. */
const stepText = (
  phase: UpdateState,
  version: string | null,
  autoCheck: boolean
): { title: string; detail: string } => {
  if (phase.status === "checking") {
    return { title: "Checking for updates", detail: "Just a moment..." };
  }
  if (version && readyVersion(phase)) {
    return {
      title: "Update available",
      detail: `Version ${version} is ready. Restart to update.`,
    };
  }
  if (version && isDownloading(phase)) {
    return {
      title: "Update available",
      detail: `Version ${version} is downloading`,
    };
  }
  if (phase.status === "error") {
    return {
      title: "Could not check for updates",
      detail: autoCheck
        ? "Backstage tries again by itself"
        : "You can check again anytime in Settings",
    };
  }
  return {
    title: "You're on the latest version",
    detail: "Backstage is fully up to date",
  };
};

/**
 * The onboarding's update step: checks at once, downloads a found update in
 * the background and offers the restart when it is ready.
 */
export function UpdateStep() {
  const phase = useUpdateStore((s) => s.phase);
  const available = useUpdateStore((s) => s.available);
  const checking = isChecking(phase);
  const downloading = isDownloading(phase);
  const progress = downloadProgress(phase);
  const ready = readyVersion(phase) !== null;
  const { autoCheckForUpdates, setAutoCheckForUpdates } = useAppSettingsStore();
  const text = stepText(phase, available?.version ?? null, autoCheckForUpdates);
  const [didCheck, setDidCheck] = useState(false);

  useEffect(() => {
    if (didCheck) {
      return;
    }
    setDidCheck(true);
    checkForUpdate({ manual: true });
  }, [didCheck]);

  return (
    <div className="flex w-full max-w-md flex-col gap-8">
      <div
        className="flex w-full items-start"
        style={{ animation: "fade-slide-up 0.38s ease-out 0ms both" }}
      >
        {checking ? (
          <Loader2 className="size-10 animate-spin text-foreground" />
        ) : (
          <RefreshCw className="size-10 text-foreground" />
        )}
      </div>

      <div
        className="flex w-full flex-col"
        style={{ animation: "fade-slide-up 0.38s ease-out 80ms both" }}
      >
        <h1 className="font-medium text-xl">{text.title}</h1>
        <p className="font-medium text-muted-foreground text-xl">
          {text.detail}
        </p>
      </div>

      {available && (ready || downloading) && (
        <Button
          className="h-14 w-full"
          disabled={!ready}
          onClick={() => {
            downloadSound();
            restartToUpdate();
          }}
          size="lg"
          style={{ animation: "fade-slide-up 0.38s ease-out 160ms both" }}
          variant="contrast"
        >
          {downloading ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" />
              {progress > 0 ? `Downloading ${progress}%` : "Downloading..."}
            </>
          ) : (
            <>
              <RotateCw className="mr-2 size-4" />
              Restart to update
            </>
          )}
        </Button>
      )}

      <div
        className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3"
        style={{ animation: "fade-slide-up 0.38s ease-out 240ms both" }}
      >
        <div className="flex-1 pr-4">
          <p className="font-medium text-sm">Check for updates automatically</p>
          <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
            Backstage checks for updates when you launch the app
          </p>
        </div>
        <Switch
          checked={autoCheckForUpdates}
          onCheckedChange={setAutoCheckForUpdates}
        />
      </div>
    </div>
  );
}
