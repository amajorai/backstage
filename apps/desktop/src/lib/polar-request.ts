import { POLAR_CONFIG } from "@/lib/polar-config";

/**
 * The Polar API version this app is written against. Without the header Polar
 * answers with whatever version is current that day.
 */
export const POLAR_API_VERSION = "2026-10";

const VERSION_HEADER = "Polar-Version";

/**
 * POSTs JSON to a Polar endpoint, pinned to POLAR_API_VERSION.
 *
 * Polar removes a version about six months after its release and then answers
 * 404 to every request that names it. Installed copies can be older than that,
 * and a 404 otherwise means "this license key does not exist", which deletes
 * the stored license. Polar puts the version on every reply from a version it
 * still serves, so a 404 without it is about the version, not the key: that
 * request is sent once more, without a version.
 */
export async function postToPolar(
  path: string,
  body: Record<string, unknown>
): Promise<Response> {
  const send = (headers: Record<string, string>) =>
    fetch(`${POLAR_CONFIG.apiUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

  const response = await send({ [VERSION_HEADER]: POLAR_API_VERSION });
  if (response.status === 404 && !response.headers.has(VERSION_HEADER)) {
    return send({});
  }
  return response;
}
