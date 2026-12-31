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
