import { auth } from "@backstage/auth";
import { env } from "@backstage/env/server";

export const POLAR_BASE =
  process.env.POLAR_ENV === "sandbox"
    ? "https://sandbox-api.polar.sh"
    : "https://api.polar.sh";

/**
 * The Polar API version the server is written against. Without the header
 * Polar answers with whatever version is current that day. Polar removes a
 * version about six months after its release and then answers 404 to it, so
 * this has to move to a newer version before then.
 */
export const POLAR_API_VERSION = "2026-10";

/** Headers for a request to Polar. Every request to Polar uses these. */
export function polarHeaders(token?: string): Record<string, string> {
  return {
    "Polar-Version": POLAR_API_VERSION,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/** The verified, lowercased account email, or null when the caller may not act for it. */
export async function verifiedCustomerEmail(
  request: Request
): Promise<string | null> {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user.emailVerified) {
    return null;
  }
  if (request.headers.has("cookie")) {
    const origin = request.headers.get("origin");
    if (
      !(
        origin &&
        [
          env.CORS_ORIGIN,
          "tauri://localhost",
          "https://tauri.localhost",
        ].includes(origin)
      )
    ) {
      return null;
    }
  }
  return session.user.email.trim().toLowerCase();
}

/**
 * IDs of Backstage's own license key benefits (POLAR_LICENSE_BENEFIT_IDS).
 * The Polar organization sells other products too, so a route may only read
 * or change a license key that belongs to one of these.
 */
export function backstageBenefitIds(): string[] {
  return (env.POLAR_LICENSE_BENEFIT_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}
