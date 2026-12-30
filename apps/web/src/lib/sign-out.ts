import { type AuthCallbacks, runAuthCall } from "./auth-answer";
import { savedDraft } from "./social/draft";

/**
 * Runs the sign-out call, then loads the home page anew, so nothing of the
 * account stays in this tab. A change of page inside the site is not enough.
 */
export function leaveAccount(
  signOut: (callbacks: AuthCallbacks) => Promise<unknown>,
  onError: () => void
): Promise<void> {
  return runAuthCall(signOut, {
    headers: {},
    onError,
    onSuccess: () => {
      savedDraft.clear();
      window.location.assign("/");
    },
  });
}
