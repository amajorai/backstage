import { load } from "@tauri-apps/plugin-store";
import { create } from "zustand";
import {
  activateLicenseKey,
  deactivateLicenseKey,
  LicenseAuthError,
  UpdateWindowEndedError,
  validateLicenseKey,
  withEndedWindow,
} from "@/lib/license-api";
import { logger } from "@/lib/logger";
import { useVersionGateStore } from "@/stores/use-version-gate-store";

const LICENSE_STORE_NAME = "license.json";
const LICENSE_KEY_FIELD = "license_key";
const ACTIVATION_ID_FIELD = "activation_id";
const VALIDATED_DATA_FIELD = "validated_data_cache";
/** Maximum age of cached validation data we'll accept when offline. 30 days. */
const CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface ValidatedLicenseData {
  id: string;
  key: string;
  displayKey: string;
  status: "granted" | "revoked" | "disabled";
  customerId: string;
  customerEmail?: string;
  customerName?: string;
  /**
   * End of the updates entitlement window. The app works forever after this
   * date, but the update checker will only offer versions released before it.
   * null means the license has no update window restriction (legacy lifetime).
   */
  expiresAt: string | null;
  usage: number;
  limitUsage: number | null;
  activationId: string;
  validatedAt: number;
}

interface LicenseState {
  isValidated: boolean;
  isValidating: boolean;
  /**
   * True when `validatedData` came from disk cache rather than a fresh server
   * validation (i.e. we're running in offline mode). Lets UI surface a banner,
   * and lets the renewal flow detect "we don't actually know if the renewal
   * landed because we couldn't reach the server".
   */
  usingCachedValidation: boolean;
  licenseKey: string | null;
  validatedData: ValidatedLicenseData | null;
  error: string | null;
  /**
   * Whether the license activation page is currently shown as an overlay. The
   * app is fully usable without a license, exports included; a license only
   * removes the export watermark. Activation opens from the export dialogs
   * ("Remove watermark") and from the settings billing section.
   */
  gateOpen: boolean;

  validateLicense: (key: string) => Promise<boolean>;
  loadStoredLicense: () => Promise<void>;
  /** False when Polar could not be asked: the license then stays as it was. */
  clearLicense: () => Promise<boolean>;
  /**
   * Opens the activation page, or the version notice when the license is
   * active but does not cover this version. `resume` runs once when it
   * closes, so the user lands back where they were (an export dialog).
   */
  openLicenseGate: (resume?: () => void) => void;
  closeLicenseGate: () => void;
}

/** What to reopen when the activation page closes (see openLicenseGate). */
let resumeAfterGate: (() => void) | null = null;

/** Returns true when the update window is set and has passed. */
export function isUpdateWindowExpired(data: ValidatedLicenseData): boolean {
  if (!data.expiresAt) {
    return false;
  }
  return new Date(data.expiresAt) < new Date();
}

/**
 * Checks this device's stored activation at Polar. An ended update window is
 * not a refusal: the license stays, with the window as this device knew it.
 */
async function checkStoredActivation(
  key: string,
  activationId: string
): Promise<ValidatedLicenseData> {
  try {
    return await validateLicenseKey(key, activationId);
  } catch (error) {
    if (!(error instanceof UpdateWindowEndedError)) {
      throw error;
    }
    const store = await load(LICENSE_STORE_NAME, {
      autoSave: false,
      defaults: {},
    });
    const known = await store.get<ValidatedLicenseData>(VALIDATED_DATA_FIELD);
    return withEndedWindow(key, activationId, known);
  }
}

/**
 * This device's own activation of `key`, when it is stored and still good.
 * Activating the key again would take a second of its device slots.
 */
async function reuseActivation(
  key: string
): Promise<ValidatedLicenseData | null> {
  const store = await load(LICENSE_STORE_NAME, {
    autoSave: false,
    defaults: {},
  });
  const activationId = await store.get<string>(ACTIVATION_ID_FIELD);
  if (!activationId || (await store.get(LICENSE_KEY_FIELD)) !== key) {
    return null;
  }
  return checkStoredActivation(key, activationId).catch((error) => {
    if (error instanceof LicenseAuthError) {
      return null;
    }
    throw error;
  });
}

/** The stored key with its cached validation, or null when missing or too old. */
async function readCachedLicense(): Promise<{
  key: string;
  data: ValidatedLicenseData;
} | null> {
  try {
    const store = await load(LICENSE_STORE_NAME, {
      autoSave: false,
      defaults: {},
    });
    const key = await store.get<string>(LICENSE_KEY_FIELD);
    const data = await store.get<ValidatedLicenseData>(VALIDATED_DATA_FIELD);
    if (key && data && Date.now() - data.validatedAt < CACHE_MAX_AGE_MS) {
      return { key, data };
    }
  } catch {
    // An unreadable store counts as no cache.
  }
  return null;
}

/**
 * Reset state used by both "no license stored" and "no usable cache after
 * transient failure" paths. Spread into a `set({...UNLICENSED_STATE, error})`
 * call so every field is explicit and no Zustand partial-merge leaks remain.
 */
const UNLICENSED_STATE: Omit<
  LicenseState,
  | "validateLicense"
  | "loadStoredLicense"
  | "clearLicense"
  | "openLicenseGate"
  | "closeLicenseGate"
  | "gateOpen"
> = {
  isValidated: false,
  isValidating: false,
  usingCachedValidation: false,
  licenseKey: null,
  validatedData: null,
  error: null,
};

export const useLicenseStore = create<LicenseState>()((set, get) => ({
  ...UNLICENSED_STATE,
  gateOpen: false,

  openLicenseGate: (resume) => {
    resumeAfterGate = resume ?? null;
    const versionGate = useVersionGateStore.getState();
    if (get().isValidated && versionGate.uncovered) {
      // The activation page closes at once for an active license.
      versionGate.reopen();
      return;
    }
    set({ gateOpen: true });
  },
  closeLicenseGate: () => {
    const resume = resumeAfterGate;
    resumeAfterGate = null;
    set({ gateOpen: false });
    resume?.();
  },

  validateLicense: async (key: string): Promise<boolean> => {
    set({ isValidating: true, error: null });
    try {
      logger.info("[License] Activating license key...");
      const validatedData =
        (await reuseActivation(key)) ?? (await activateLicenseKey(key));

      const store = await load(LICENSE_STORE_NAME, {
        autoSave: true,
        defaults: {},
      });
      await store.set(LICENSE_KEY_FIELD, key);
      await store.set(ACTIVATION_ID_FIELD, validatedData.activationId);
      await store.set(VALIDATED_DATA_FIELD, validatedData);
      await store.save();

      set({
        isValidated: true,
        isValidating: false,
        usingCachedValidation: false,
        licenseKey: key,
        validatedData,
        error: null,
      });
      logger.info(
        { customerId: validatedData.customerId },
        "[License] Activated"
      );
      return true;
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error";
      logger.error({ err: error }, "[License] Activation failed");
      set({ ...UNLICENSED_STATE, error: errorMessage });
      return false;
    }
  },

  loadStoredLicense: async (): Promise<void> => {
    set({ isValidating: true, error: null });
    try {
      logger.info("[License] Loading stored license...");
      const store = await load(LICENSE_STORE_NAME, {
        autoSave: false,
        defaults: {},
      });
      const storedKey = await store.get<string>(LICENSE_KEY_FIELD);
      const storedActivationId = await store.get<string>(ACTIVATION_ID_FIELD);

      if (!(storedKey && storedActivationId)) {
        logger.info("[License] No stored license found");
        set({ ...UNLICENSED_STATE });
        return;
      }

      const validatedData = await checkStoredActivation(
        storedKey,
        storedActivationId
      );

      // Refresh the cache with the latest validated data
      const writeStore = await load(LICENSE_STORE_NAME, {
        autoSave: true,
        defaults: {},
      });
      await writeStore.set(VALIDATED_DATA_FIELD, validatedData);
      await writeStore.save();

      set({
        isValidated: true,
        isValidating: false,
        usingCachedValidation: false,
        licenseKey: storedKey,
        validatedData,
        error: null,
      });
      logger.info("[License] Stored license validated");
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error";

      if (error instanceof LicenseAuthError) {
        // Definitive auth failure → clear stored credentials AND cache
        logger.warn(
          { err: error },
          "[License] Stored license rejected by server, clearing"
        );
        try {
          const store = await load(LICENSE_STORE_NAME, {
            autoSave: true,
            defaults: {},
          });
          await store.delete(LICENSE_KEY_FIELD);
          await store.delete(ACTIVATION_ID_FIELD);
          await store.delete(VALIDATED_DATA_FIELD);
          await store.save();
        } catch {
          // ignore cleanup errors
        }
        set({ ...UNLICENSED_STATE, error: errorMessage });
        return;
      }

      // Transient error (network / 5xx) — fall back to cached validatedData
      // so the user can keep using the app offline. The cache is refreshed on
      // every successful validation, so it should usually be current.
      const cached = await readCachedLicense();
      if (cached) {
        logger.warn(
          { err: error, cachedAgeMs: Date.now() - cached.data.validatedAt },
          "[License] Transient validation error, using cached license data"
        );
        set({
          isValidated: true,
          isValidating: false,
          usingCachedValidation: true,
          licenseKey: cached.key,
          validatedData: cached.data,
          error: null,
        });
        return;
      }

      logger.warn(
        { err: error },
        "[License] Transient validation error, no usable cache"
      );
      // No cache to fall back on — fully reset to unlicensed state. Avoids a
      // stale in-memory `validatedData` being misread as a valid license by
      // downstream callers (e.g. the renewal refresh flow).
      set({ ...UNLICENSED_STATE, error: errorMessage });
    }
  },

  clearLicense: async (): Promise<boolean> => {
    const { licenseKey, validatedData } = get();
    logger.info("[License] Deactivating license...");

    if (licenseKey && validatedData?.activationId) {
      try {
        await deactivateLicenseKey(licenseKey, validatedData.activationId);
        logger.info("[License] Deactivated via API");
      } catch (error) {
        // The key stays: without it this device could not be freed later.
        logger.error({ err: error }, "[License] Failed to deactivate via API");
        return false;
      }
    }

    try {
      const store = await load(LICENSE_STORE_NAME, {
        autoSave: true,
        defaults: {},
      });
      await store.delete(LICENSE_KEY_FIELD);
      await store.delete(ACTIVATION_ID_FIELD);
      await store.delete(VALIDATED_DATA_FIELD);
      await store.save();
    } catch (error) {
      logger.error({ err: error }, "[License] Failed to clear stored license");
    }

    set({ ...UNLICENSED_STATE });
    return true;
  },
}));
