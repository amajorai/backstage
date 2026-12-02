import { auth } from "@backstage/auth";
import { env } from "@backstage/env/server";

export const POLAR_BASE =
  process.env.POLAR_ENV === "sandbox"
    ? "https://sandbox-api.polar.sh"
    : "https://api.polar.sh";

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
