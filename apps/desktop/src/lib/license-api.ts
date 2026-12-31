import { createDeviceLabel } from "@/lib/device-label";
import { logger } from "@/lib/logger";
import { POLAR_CONFIG } from "@/lib/polar-config";
import { postToPolar } from "@/lib/polar-request";
import type { ValidatedLicenseData } from "@/stores/use-license-store";

/** Giving up on an activation that still lands costs a device: wait longer. */
const ACTIVATION_ANSWER_MS = 30_000;

/**
 * Polar's own text for a key past its `expires_at`. The status is the same as
 * for a key that does not exist, so only the text tells them apart.
 */
const WINDOW_ENDED = /\bexpired\b/i;
const NOT_ACTIVE = /no longer active/i;

/** Polar's explanation of a refusal, or "" when the reply has none. */
async function readDetail(response: Response): Promise<string> {
  const body = await response.json().catch(() => null);
  return typeof body?.detail === "string" ? body.detail : "";
}

/** Polar refuses an activation with 403 for three different reasons. */
function activationRefusal(detail: string): string {
  if (WINDOW_ENDED.test(detail)) {
    return "The update period of this license has ended, so it can't be activated on a new device. Renew your updates, then try again.";
  }
  if (NOT_ACTIVE.test(detail)) {
    return "This license is no longer active.";
  }
  return "This license is already activated on another device. Deactivate it from your account portal first, then try again.";
}

export async function activateLicenseKey(
  key: string
): Promise<ValidatedLicenseData> {
  const response = await postToPolar(
    "/v1/customer-portal/license-keys/activate",
    {
      key,
      organization_id: POLAR_CONFIG.organizationId,
      label: createDeviceLabel(),
    },
    ACTIVATION_ANSWER_MS
  );

  if (!response.ok) {
    if (response.status === 404) {
      throw new Error("License key not found");
    }
    if (response.status === 403) {
      throw new Error(activationRefusal(await readDetail(response)));
    }
    if (response.status === 422) {
      const errorData = await response.json();
      throw new Error(errorData.detail?.[0]?.msg || "Invalid license key");
    }
    throw new Error(`Activation failed: ${response.statusText}`);
  }

  const data = await response.json();

  if (data.license_key?.status !== "granted") {
    throw new Error(`License is ${data.license_key?.status || "invalid"}`);
  }

  return {
    id: data.license_key.id,
    key: data.license_key.key,
    displayKey: data.license_key.display_key,
    status: data.license_key.status,
    customerId: data.license_key.customer_id,
    customerEmail: data.license_key.customer?.email,
    customerName: data.license_key.customer?.name,
    expiresAt: data.license_key.expires_at ?? null,
    usage: data.license_key.usage,
    limitUsage: data.license_key.limit_usage,
    activationId: data.id,
    validatedAt: Date.now(),
  };
}

/**
 * Error thrown when the license is *definitively* invalid (revoked, missing,
 * deactivated). Callers should clear stored credentials.
 * Distinguished from transient network / server errors which should NOT nuke
 * a valid stored license.
 */
export class LicenseAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LicenseAuthError";
  }
}

/**
 * Error thrown when the key is good but its update window has ended. That only
 * restricts which app versions it covers (see use-app-updater): the license
 * itself stays.
 */
export class UpdateWindowEndedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UpdateWindowEndedError";
  }
}

/**
 * The license to go on with when Polar only says that its window has ended:
 * `known` is what this device last saved. Without a past end date there, the
 * end is now, so a version from inside the window is never refused.
 */
export function withEndedWindow(
  key: string,
  activationId: string,
  known: ValidatedLicenseData | null | undefined
): ValidatedLicenseData {
  const now = Date.now();
  const end = known?.expiresAt;
  return {
    id: "",
    displayKey: `****-${key.slice(-6)}`,
    customerId: "",
    usage: 0,
    limitUsage: null,
    ...known,
    key,
    activationId,
    status: "granted",
    expiresAt:
      end && Date.parse(end) < now ? end : new Date(now - 1).toISOString(),
    validatedAt: now,
  };
}

export async function validateLicenseKey(
  key: string,
  activationId: string
): Promise<ValidatedLicenseData> {
  const response = await postToPolar(
    "/v1/customer-portal/license-keys/validate",
    {
      key,
      organization_id: POLAR_CONFIG.organizationId,
      activation_id: activationId,
    }
  );

  if (!response.ok) {
    // Polar answers 404 for a key or activation that is gone, revoked or
    // disabled, and also for one whose update window has ended. A 404 page
    // that is not JSON is not from Polar: reading it throws, as a network
    // error does.
    if (response.status === 404) {
      const { detail } = await response.json();
      if (WINDOW_ENDED.test(String(detail))) {
        throw new UpdateWindowEndedError(detail);
      }
      throw new LicenseAuthError("License key not found");
    }
    if (response.status === 422) {
      const errorData = await response.json();
      throw new LicenseAuthError(
        errorData.detail?.[0]?.msg || "Invalid license key"
      );
    }
    // Anything else (rate limit, 5xx, a refusal by a proxy on the way) says
    // nothing about the license: don't nuke credentials
    throw new Error(`Validation failed (transient): ${response.statusText}`);
  }

  const data = await response.json();

  // Revoked / disabled is a definitive auth failure
  if (data.status !== "granted") {
    throw new LicenseAuthError(`License is ${data.status}`);
  }

  return {
    id: data.id,
    key: data.key,
    displayKey: data.display_key,
    status: data.status,
    customerId: data.customer_id,
    customerEmail: data.customer?.email,
    customerName: data.customer?.name,
    expiresAt: data.expires_at ?? null,
    usage: data.usage,
    limitUsage: data.limit_usage,
    activationId,
    validatedAt: Date.now(),
  };
}

/** Frees this device at Polar. Throws when it may still count as activated. */
export async function deactivateLicenseKey(
  key: string,
  activationId: string
): Promise<void> {
  const response = await postToPolar(
    "/v1/customer-portal/license-keys/deactivate",
    {
      key,
      organization_id: POLAR_CONFIG.organizationId,
      activation_id: activationId,
    }
  );

  if (response.status >= 500 || [408, 429].includes(response.status)) {
    throw new Error(`Deactivation failed: ${response.status}`);
  }
  if (!response.ok && response.status !== 404) {
    logger.warn(
      { status: response.status },
      "[License] Deactivation API returned non-success"
    );
  }
}
