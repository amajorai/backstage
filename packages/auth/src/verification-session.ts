import { APIError } from "better-auth/api";

/** Reads the session a request carries, or null when it carries none. */
export type SessionLookup = (
  headers: Headers
) => Promise<{ user: { id: string } } | null>;

/**
 * Makes a hook for better-auth's `onEmailVerification`, which runs before an
 * email is marked verified. The link in the mail is not enough: the browser
 * that opens it must already be signed in as the account the link names.
 *
 * Without this, anyone can sign up with another person's email and their own
 * password. If that person opens the mail, the stranger's account becomes
 * verified, and a verified email is what opens that person's purchases.
 *
 * Any other browser is sent to `signInUrl`, and the email stays unverified.
 */
export function requireOwnSession(
  getSession: SessionLookup,
  signInUrl: string
) {
  return async (user: { id: string }, request?: Request): Promise<void> => {
    const session = request ? await getSession(request.headers) : null;
    if (session?.user.id === user.id) {
      return;
    }
    throw new APIError("FOUND", undefined, { location: signInUrl });
  };
}
