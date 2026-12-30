// Billing: the license and its portal.
import { Button } from "@repo/ui/button";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "@yusufceng1z/ding-react";
import { ExternalLink } from "lucide-react";
import { useCallback, useState } from "react";
import { SettingRow } from "@/components/settings/setting-row";
import { POLAR_CONFIG } from "@/lib/polar-config";
import { click as playClick, delete_ as playDelete } from "@/lib/sounds";
import { useLicenseStore } from "@/stores/use-license-store";

const TRANSFER_TEXT =
  "To transfer to another device, deactivate here first and reactivate via the portal.";
const FREE_TEXT =
  'Not activated. Every feature is free, exports included. Free exports carry a small "Made with Backstage" badge; activate a license to remove it.';

/** One id, so a new answer replaces the message of an earlier try. */
const TOAST_ID = "license-deactivate";

export function BillingSettings() {
  const { isValidated, validatedData, clearLicense, openLicenseGate } =
    useLicenseStore();
  const [deactivating, setDeactivating] = useState(false);

  const handleManageLicense = useCallback(() => {
    openUrl(POLAR_CONFIG.customerPortalUrl);
  }, []);

  const handleDeactivate = useCallback(async () => {
    setDeactivating(true);
    const deactivated = await clearLicense();
    setDeactivating(false);
    if (deactivated) {
      toast.success("License deactivated", { id: TOAST_ID });
      return;
    }
    toast.error("License not deactivated", {
      id: TOAST_ID,
      description:
        "The license server could not be reached, so your license is still active on this device. Check your internet connection and try again.",
    });
  }, [clearLicense]);

  const email = validatedData?.customerEmail;
  const activeText = email ? `${email} · ${TRANSFER_TEXT}` : TRANSFER_TEXT;

  return (
    <div className="space-y-4">
      <p className="pl-2 font-medium text-muted-foreground text-xs">Billing</p>
      <div>
        <SettingRow
          description={isValidated ? activeText : FREE_TEXT}
          title="License"
        >
          {isValidated ? (
            <>
              <Button
                onClick={() => {
                  playClick();
                  handleManageLicense();
                }}
                size="sm"
                variant="ghost"
              >
                <ExternalLink className="mr-2 size-4" />
                Manage
              </Button>
              <Button
                disabled={deactivating}
                onClick={() => {
                  playDelete();
                  handleDeactivate();
                }}
                size="sm"
                variant="destructive"
              >
                Deactivate
              </Button>
            </>
          ) : (
            <Button
              onClick={() => {
                playClick();
                openLicenseGate();
              }}
              size="sm"
            >
              Activate
            </Button>
          )}
        </SettingRow>
      </div>
    </div>
  );
}
