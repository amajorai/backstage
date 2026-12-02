import { Button } from "@repo/ui/button";
import {
  Loader2,
  MonitorX,
  RefreshCw,
  Settings,
  ShieldAlert,
} from "lucide-react";
import { useState } from "react";
import * as sounds from "@/lib/sounds";
import {
  type CaptureCapabilities,
  openCapturePermissionSettings,
} from "@/studio/lib/native";

interface CaptureGateProps {
  capabilities: CaptureCapabilities;
  checking: boolean;
  onRecheck: () => void;
}

/** True when the recorder cannot start until the user does something. */
export const captureBlocked = (capabilities: CaptureCapabilities): boolean =>
  !capabilities.screen || capabilities.permission === "denied";

/**
 * Why recording cannot start on this system: an unsupported session (for
 * example Linux Wayland) or a screen recording permission that was refused.
 */
export const CaptureGate = ({
  capabilities,
  checking,
  onRecheck,
}: CaptureGateProps) => {
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const denied = capabilities.screen && capabilities.permission === "denied";

  const recheckButton = (
    <Button
      disabled={checking}
      onClick={() => {
        sounds.click();
        onRecheck();
      }}
      variant={denied ? "ghost" : "outline"}
    >
      {checking ? <Loader2 className="animate-spin" /> : <RefreshCw />}
      Check again
    </Button>
  );

  if (!denied) {
    return (
      <div className="flex flex-col items-center gap-3 px-8 py-12 text-center">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
          <MonitorX aria-hidden="true" className="size-6" />
        </span>
        <h3 className="font-semibold text-base">
          This screen cannot be recorded yet
        </h3>
        <p className="max-w-md text-muted-foreground text-sm leading-relaxed">
          {capabilities.reason ??
            "Backstage cannot capture the screen in this session."}
        </p>
        {recheckButton}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-3 px-8 py-12 text-center">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-500">
        <ShieldAlert aria-hidden="true" className="size-6" />
      </span>
      <h3 className="font-semibold text-base">Allow screen recording</h3>
      <p className="max-w-md text-muted-foreground text-sm leading-relaxed">
        macOS asks you to allow Backstage to record the screen. Turn on
        Backstage under Privacy and Security, Screen Recording, then come back
        and check again. macOS may ask you to reopen the app.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button
          onClick={() => {
            sounds.click();
            setSettingsError(null);
            openCapturePermissionSettings().catch(() =>
              setSettingsError(
                "The settings could not be opened. Open System Settings, Privacy and Security, Screen Recording."
              )
            );
          }}
        >
          <Settings />
          Open settings
        </Button>
        {recheckButton}
      </div>
      {settingsError ? (
        <p className="text-destructive text-xs" role="alert">
          {settingsError}
        </p>
      ) : null}
    </div>
  );
};
