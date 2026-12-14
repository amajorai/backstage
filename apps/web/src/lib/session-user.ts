import { env } from "@backstage/env/web";

// better-auth's session cookie, with the __Secure- prefix on https.
const SESSION_COOKIE = /(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=/;

/**
 * The id of the account a request is signed in as, asked of the account
 * server with the request's own cookie. Null when the request has no session
 * cookie, the session is over, or the account server does not answer within
 * two seconds. Only the id is kept, never the email or name.
 */
export async function sessionUserId(
  cookie: string | null,
  requestId: string
): Promise<string | null> {
  if (!(cookie && SESSION_COOKIE.test(cookie))) {
    return null;
  }
  try {
    const response = await fetch(
      `${env.NEXT_PUBLIC_SERVER_URL}/api/auth/get-session`,
      {
        cache: "no-store",
        headers: { cookie, "x-request-id": requestId },
        signal: AbortSignal.timeout(2000),
      }
    );
    if (!response.ok) {
      return null;
    }
    const body = (await response.json()) as { user?: { id?: unknown } } | null;
    const id = body?.user?.id;
    return typeof id === "string" && id.length > 0 ? id.slice(0, 64) : null;
  } catch {
    return null;
  }
}
