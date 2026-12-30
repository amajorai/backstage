// What the app does once when it starts: move old data, read the license and
// the settings, and bring back the tabs of the last session.
import { useEffect } from "react";
import type { Page } from "@/App";
import { setAxiomLoggingEnabled } from "@/lib/logger";
import { runMigrations } from "@/lib/migration";
import { initPostHog, trackPage } from "@/lib/posthog";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { useGalleryStore } from "@/stores/use-gallery-store";
import { useLicenseStore } from "@/stores/use-license-store";
import { useTabsStore } from "@/stores/use-tabs-store";

/** Returns whether the settings or the license are still loading. */
export function useAppStartup(page: Page): boolean {
  const isGalleryLoaded = useGalleryStore((s) => s.isLoaded);
  const {
    isValidated,
    isValidating,
    loadStoredLicense,
    gateOpen: licenseGateOpen,
    closeLicenseGate,
  } = useLicenseStore();
  const { loadSettings, isInitialLoadDone, analyticsEnabled, loggingEnabled } =
    useAppSettingsStore();

  useEffect(() => {
    // App-data migration must finish first — it moves files from the old
    // `pub.youtube.desktop` appdata dir to the current one. Reading the
    // license/settings before it completes can show a freshly-installed user
    // as unlicensed on upgrade from the rebranded build.
    (async () => {
      try {
        await runMigrations();
      } catch {
        // best-effort migration; still load license/settings
      }
      loadStoredLicense();
      loadSettings();
    })();
  }, [loadStoredLicense, loadSettings]);

  useEffect(() => {
    if (!isInitialLoadDone) {
      return;
    }
    initPostHog(analyticsEnabled);
    setAxiomLoggingEnabled(loggingEnabled);
  }, [isInitialLoadDone, analyticsEnabled, loggingEnabled]);

  useEffect(() => {
    trackPage(page);
  }, [page]);

  // Restore persisted tabs once gallery and settings are ready
  useEffect(() => {
    if (!(isInitialLoadDone && isGalleryLoaded)) {
      return;
    }
    useTabsStore.getState().restorePersistedTabs();
  }, [isInitialLoadDone, isGalleryLoaded]);

  // Once the license activates while the activation page is open, close it;
  // closing reopens the export dialog the user came from, now unwatermarked.
  useEffect(() => {
    if (!(isValidated && licenseGateOpen)) {
      return;
    }
    closeLicenseGate();
  }, [isValidated, licenseGateOpen, closeLicenseGate]);

  return !isInitialLoadDone || (isValidating && !isValidated);
}
