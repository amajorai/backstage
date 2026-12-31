import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { appCacheDir, join } from "@tauri-apps/api/path";
import { exists, remove } from "@tauri-apps/plugin-fs";
import { openUrl } from "@tauri-apps/plugin-opener";
import { check } from "@tauri-apps/plugin-updater";
import { toast } from "@yusufceng1z/ding-react";
import { useEffect } from "react";
import {
  betaOffer,
  type ManualUpdate,
  windowOffer,
} from "@/hooks/update-offer";
import {
  getLatestRelease,
  getMaxEntitledVersion,
  isVersionOutsideEntitlement,
} from "@/lib/github-releases";
import { logger } from "@/lib/logger";
import { watchQuitInstall } from "@/lib/updates/quit-guard";
import {
  dispatch,
  setPendingUpdate,
  setUpdateCheck,
} from "@/lib/updates/update-runner";
import {
  type InstallInfo,
  isChecking,
  useUpdateStore,
} from "@/lib/updates/update-store";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import {
  isUpdateWindowExpired,
  useLicenseStore,
  type ValidatedLicenseData,
} from "@/stores/use-license-store";
import { useVersionGateStore } from "@/stores/use-version-gate-store";

/** How often a running app looks for an update again. */
export const RECHECK_MS = 4 * 60 * 60 * 1000;

async function cleanInstallerCache() {
  try {
    // appCacheDir has no trailing separator: join, do not append.
    const updatesDir = await join(await appCacheDir(), "updates");
    if (await exists(updatesDir)) {
      await remove(updatesDir, { recursive: true });
    }
  } catch {
    // Cleanup failure is non-critical
  }
}

function notifyManualUpdate(update: ManualUpdate) {
  useUpdateStore.getState().setManualUpdate(update);
  toast.info(update.prerelease ? "Beta update available" : "Update Available", {
    description: `Version ${update.version} is available to download.`,
    duration: 10_000,
    action: {
      label: "View release",
      onClick: () => {
        openUrl(update.url);
      },
    },
  });
}

// ─── Session guards (resettable so renewal mid-session can re-fire checks) ───

let sessionChecked = false;
/** The license and window the version gate was last checked for. */
let gateCheckedFor: string | null = null;

/** Names a license and its update window; null without a license. */
export const updateWindowOf = (
  data: ValidatedLicenseData | null
): string | null => (data ? `${data.id} ${data.expiresAt}` : null);

// ─── Install kind ─────────────────────────────────────────────────────────────

/** Asks Rust once; any doubt means "not silent", so no install on quit. */
export async function loadInstallInfo(): Promise<InstallInfo> {
  const known = useUpdateStore.getState().installInfo;
  if (known) {
    return known;
  }
  const info = await invoke<InstallInfo>("update_install_info").catch(
    () => null
  );
  const installInfo: InstallInfo = {
    kind: info?.kind ?? "other",
    silent: info?.silent === true,
  };
  useUpdateStore.setState({ installInfo });
  return installInfo;
}

// ─── Update check ─────────────────────────────────────────────────────────────

/**
 * Looks for an update. Inside the license's update window a stable update
 * downloads in the background and then asks to restart (`update-machine`);
 * betas and releases after an ended window are offered as a manual download.
 * `manual` checks (Settings, command palette, onboarding) always answer.
 */
export async function checkForUpdate(
  options: { manual?: boolean } = {}
): Promise<void> {
  const manual = options.manual ?? false;
  if (isChecking(useUpdateStore.getState().phase)) {
    return;
  }
  dispatch({ type: "checkStarted", manual });
  // Already downloading or ready: the machine answered, nothing to check.
  if (!isChecking(useUpdateStore.getState().phase)) {
    return;
  }
  useUpdateStore.getState().setManualUpdate(null);
  try {
    const betaEnabled = useAppSettingsStore.getState().betaUpdatesEnabled;
    const licenseData = useLicenseStore.getState().validatedData;
    const currentVersion = await getVersion();

    // Update window expired: respect `expiresAt`, follow the chosen channel.
    if (licenseData && isUpdateWindowExpired(licenseData)) {
      const release = await getLatestRelease({
        includePrerelease: betaEnabled,
        updatesUntil: new Date(licenseData.expiresAt as string),
      });
      const offer = windowOffer(release, currentVersion);
      if (offer) {
        notifyManualUpdate(offer);
      }
      dispatch({ type: "checkNone" });
      return;
    }

    const update = await check();
    // Beta opt-in: offer the newest pre-release when it beats both the
    // running version and the stable update just found.
    if (betaEnabled) {
      // GitHub out of reach must not stop the stable update.
      const release = await getLatestRelease({ includePrerelease: true }).catch(
        () => null
      );
      const offer = betaOffer(
        release,
        currentVersion,
        update ? update.version : null
      );
      if (offer) {
        notifyManualUpdate(offer);
      }
    }
    if (!update) {
      dispatch({ type: "checkNone" });
      return;
    }
    await loadInstallInfo();
    await cleanInstallerCache();
    setPendingUpdate(update);
    dispatch({ type: "checkFound", version: update.version });
  } catch (error) {
    logger.warn({ err: error }, "[Updater] Check failed");
    dispatch({
      type: "checkFailed",
      reason: error instanceof Error ? error.message : String(error),
      now: Date.now(),
    });
  }
}

/**
 * Every check that Backstage starts by itself: at start, every few hours, the
 * retry after a failure and coming back online. It reads the switch when the
 * check is due, so a check that was already waiting stops with it too.
 */
export async function automaticCheck(): Promise<void> {
  if (useAppSettingsStore.getState().autoCheckForUpdates) {
    await checkForUpdate();
  }
}

setUpdateCheck((manual) =>
  manual ? checkForUpdate({ manual }) : automaticCheck()
);

/** The first check of a session, a moment after the start. */
export function scheduleFirstCheck(): void {
  if (sessionChecked) {
    return;
  }
  sessionChecked = true;
  setTimeout(() => {
    if (!useAppSettingsStore.getState().autoCheckForUpdates) {
      // Switched off while it waited: due again once the switch is back on.
      sessionChecked = false;
      return;
    }
    automaticCheck().catch(() => undefined);
  }, 3000);
}

// ─── Version gate check ───────────────────────────────────────────────────────

/**
 * Turns the version gate on or off for the current license. A check that
 * cannot tell (offline, GitHub out of reach) leaves it as it is.
 */
export async function checkVersionGate() {
  const { validatedData: licenseData, usingCachedValidation } =
    useLicenseStore.getState();
  const { clearGate, setGate } = useVersionGateStore.getState();
  if (!(licenseData?.expiresAt && isUpdateWindowExpired(licenseData))) {
    clearGate();
    return;
  }

  // If license data came from disk cache (Polar unreachable), `expiresAt` may
  // be stale — possibly a renewal landed server-side but we can't see it.
  // Fail open: don't block the user based on data we can't trust.
  if (usingCachedValidation) {
    logger.warn(
      "[VersionGate] Skipping gate decision: license data from cache, can't trust entitlement window"
    );
    return;
  }

  try {
    const currentVersion = await getVersion();
    const updatesUntil = new Date(licenseData.expiresAt);
    const outside = await isVersionOutsideEntitlement(
      currentVersion,
      updatesUntil
    );
    const maxVersion = outside
      ? await getMaxEntitledVersion(updatesUntil)
      : null;
    const { validatedData: licenseNow } = useLicenseStore.getState();
    if (updateWindowOf(licenseNow) !== updateWindowOf(licenseData)) {
      // Another license since: `followLicense` checks that one.
      return;
    }
    // Guard against degenerate case: no releases within the entitlement window
    // means we can't render a useful download link. Skip the gate.
    if (maxVersion) {
      setGate(currentVersion, maxVersion);
    } else {
      clearGate();
    }
  } catch (error) {
    logger.warn(
      { err: error },
      "[VersionGate] Failed to check entitlement, not blocking app"
    );
  }
}

/**
 * Checks the gate once per license and window: at start, and again when a
 * license is activated, renewed or removed while the app runs, so the gate
 * never outlives the license it was about.
 */
export function followLicense(updateWindow: string | null): void {
  if (updateWindow === gateCheckedFor) {
    return;
  }
  gateCheckedFor = updateWindow;
  const { validatedData } = useLicenseStore.getState();
  if (!(validatedData && isUpdateWindowExpired(validatedData))) {
    useVersionGateStore.getState().clearGate();
    return;
  }
  // Delay slightly so license data is fully settled
  setTimeout(() => checkVersionGate(), 4000);
}

export type RenewalResult = "offline" | "inactive" | "uncovered" | "covered";

/** Asks Polar again after the user renewed, then checks for updates again. */
export async function checkRenewal(): Promise<RenewalResult> {
  // Before the license loads: the hook starts the update check right after it.
  sessionChecked = false;
  await useLicenseStore.getState().loadStoredLicense();
  const { isValidated, usingCachedValidation } = useLicenseStore.getState();
  // From the disk cache we genuinely don't know whether the renewal landed.
  if (usingCachedValidation) {
    return "offline";
  }
  await checkVersionGate();
  if (!isValidated) {
    return "inactive";
  }
  return useVersionGateStore.getState().uncovered ? "uncovered" : "covered";
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useAppUpdater() {
  const isInitialLoadDone = useAppSettingsStore((s) => s.isInitialLoadDone);
  const autoCheckForUpdates = useAppSettingsStore((s) => s.autoCheckForUpdates);
  const updateWindow = useLicenseStore((s) => updateWindowOf(s.validatedData));
  const isValidating = useLicenseStore((s) => s.isValidating);

  useEffect(() => {
    // Everyone gets update checks, licensed or not. Wait for the stored
    // license to load so a licensee's update window is respected.
    if (!isInitialLoadDone || isValidating) {
      return;
    }

    followLicense(updateWindow);

    if (autoCheckForUpdates) {
      scheduleFirstCheck();
    }
  }, [isInitialLoadDone, autoCheckForUpdates, updateWindow, isValidating]);

  // Again every 4 hours while the app runs.
  useEffect(() => {
    if (!(isInitialLoadDone && autoCheckForUpdates)) {
      return;
    }
    // A retry that came due while the switch was off runs now.
    dispatch({ type: "autoCheckOn" });
    const timer = setInterval(() => {
      automaticCheck().catch(() => undefined);
    }, RECHECK_MS);
    return () => clearInterval(timer);
  }, [isInitialLoadDone, autoCheckForUpdates]);

  // Back online after a failed check or download: try again at once.
  useEffect(() => {
    const online = () => dispatch({ type: "online" });
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, []);

  useEffect(() => {
    loadInstallInfo().catch(() => undefined);
    return watchQuitInstall();
  }, []);
}
