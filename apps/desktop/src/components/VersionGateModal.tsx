// biome-ignore-all lint/style/useFilenamingConvention: the desktop components are PascalCase files; renaming this one pulls its importers into an unrelated change
import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaDescription,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "@yusufceng1z/ding-react";
import { Info, RefreshCw } from "lucide-react";
import { useState } from "react";
import { checkRenewal } from "@/hooks/use-app-updater";
import { releaseTagUrl } from "@/lib/github-releases";
import { POLAR_CONFIG } from "@/lib/polar-config";
import { WATERMARK_TEXT } from "@/lib/watermark";
import { useLicenseStore } from "@/stores/use-license-store";
import { useVersionGateStore } from "@/stores/use-version-gate-store";

/** One id, so a new answer replaces the message of an earlier try. */
const TOAST_ID = "license-refresh";

/**
 * Shown once per launch, and again from "Remove watermark", when the running
 * version came out after the license's update window. Nothing is blocked:
 * this version works like the free one (exports carry the badge) until the
 * user renews or reinstalls the version their license covers.
 */
export function VersionGateModal() {
  const { uncovered, dismissed, runningVersion, entitledVersion, dismiss } =
    useVersionGateStore();
  const closeLicenseGate = useLicenseStore((s) => s.closeLicenseGate);
  const [refreshing, setRefreshing] = useState(false);

  if (!uncovered || dismissed) {
    return null;
  }

  const releaseUrl = releaseTagUrl(entitledVersion);

  // Back to the export dialog the notice was opened from, if any.
  const close = () => {
    dismiss();
    closeLicenseGate();
  };

  const handleCheckRenewal = async () => {
    setRefreshing(true);
    try {
      const result = await checkRenewal();
      if (result === "offline") {
        toast.error("Couldn't reach license server", {
          id: TOAST_ID,
          description:
            "Check your internet connection and try again. We can't verify a renewal while offline.",
        });
        return;
      }

      if (result === "uncovered") {
        toast.info("Still outside entitlement", {
          id: TOAST_ID,
          description:
            "Your renewal may not have processed yet. Try again in a minute.",
        });
        return;
      }
      if (result === "inactive") {
        toast.error("Your license is not active", {
          id: TOAST_ID,
          description:
            useLicenseStore.getState().error ??
            "Activate it again in Settings, under Billing.",
        });
      } else {
        toast.success("License refreshed", {
          id: TOAST_ID,
          description: "Your license covers this version.",
        });
      }
      closeLicenseGate();
    } catch {
      toast.error("Couldn't refresh license", {
        id: TOAST_ID,
        description: "Check your internet connection and try again.",
      });
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <Credenza
      onOpenChange={(open) => {
        if (!open) {
          close();
        }
      }}
      open
    >
      <CredenzaContent className="max-w-md">
        <CredenzaHeader>
          <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-muted">
            <Info className="size-5 text-foreground" />
          </div>
          <CredenzaTitle>
            Your license covers up to v{entitledVersion}
          </CredenzaTitle>
          <CredenzaDescription className="space-y-2">
            <span className="block">
              You are running{" "}
              <strong className="text-foreground">v{runningVersion}</strong>,
              which was released after your update window closed. Your license
              covers updates up to{" "}
              <strong className="text-foreground">v{entitledVersion}</strong>.
            </span>
            <span className="block text-muted-foreground">
              Everything keeps working. On this version your exports get the
              free "{WATERMARK_TEXT}" badge. Renew to remove it, or reinstall v
              {entitledVersion} to export without it.
            </span>
          </CredenzaDescription>
        </CredenzaHeader>
        <div className="mt-4 flex flex-col gap-2">
          <Button
            className="w-full"
            onClick={() => openUrl(releaseUrl)}
            variant="default"
          >
            Download v{entitledVersion}
          </Button>
          <Button
            className="w-full"
            onClick={() => openUrl(POLAR_CONFIG.pricingUrl)}
            variant="outline"
          >
            Renew updates
          </Button>
          <Button
            className="w-full gap-2"
            disabled={refreshing}
            onClick={handleCheckRenewal}
            size="sm"
            variant="ghost"
          >
            <RefreshCw
              className={`size-3 ${refreshing ? "animate-spin" : ""}`}
            />
            I've already renewed, refresh license
          </Button>
          <Button className="w-full" onClick={close} size="sm" variant="ghost">
            Keep using this version
          </Button>
        </div>
      </CredenzaContent>
    </Credenza>
  );
}
