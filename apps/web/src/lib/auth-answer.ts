/** What went wrong, from the account server or on the way to it. */
export interface AuthError {
  code?: string;
  message?: string;
}

/** The fetch options handed to a better-auth call. */
export interface AuthCallbacks {
  /** Carries the human check's token to the account server. */
  headers: Record<string, string>;
  onError: (context: { error: AuthError }) => void;
  onSuccess: () => void;
}

const UNREACHABLE =
  "We could not reach Backstage. Check your connection and try again.";
const NO_REASON = "That did not work just now. Try again in a few minutes.";

/**
 * What to tell the person. The status text is no help: browsers leave it empty
 * over HTTP/2, so a gateway's error page would show as an empty message.
 */
export const authErrorWords = (error: AuthError): string =>
  error.message || NO_REASON;

/**
 * Runs a call to the account server and always ends in one of its callbacks.
 * better-auth calls `onError` for an answer that says no, but it throws when
 * there is no answer at all, as without a connection.
 */
export async function runAuthCall(
  call: (callbacks: AuthCallbacks) => Promise<unknown>,
  callbacks: AuthCallbacks
): Promise<void> {
  let answered = false;
  try {
    await call({
      headers: callbacks.headers,
      onError: (context) => {
        answered = true;
        callbacks.onError(context);
      },
      onSuccess: () => {
        answered = true;
        callbacks.onSuccess();
      },
    });
  } catch (error) {
    if (answered) {
      throw error;
    }
    callbacks.onError({ error: { message: UNREACHABLE } });
  }
}
