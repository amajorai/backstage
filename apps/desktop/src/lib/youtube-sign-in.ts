// Words for the ways a YouTube sign-in command can stop short. The Rust side
// (`src-tauri/src/youtube_oauth/mod.rs`, `Failure::code`) reports short
// codes; `browser_failed` is the web view's own. Pure, so it is unit-tested
// (`__tests__/youtube-sign-in.test.ts`).

export interface SignInFailure {
  code: string;
  title: string;
  detail: string;
}

const FAILURES: Record<string, Omit<SignInFailure, "code">> = {
  cancelled: {
    title: "The sign-in was cancelled",
    detail:
      "Google reported that access was not allowed. Sign in again when you are ready.",
  },
  timeout: {
    title: "The sign-in timed out",
    detail:
      "Google did not send Backstage an answer within five minutes. Sign in again.",
  },
  offline: {
    title: "Could not reach Google",
    detail: "Check your internet connection and try again.",
  },
  client_missing: {
    title: "Enter your Client ID and secret",
    detail:
      "Paste both values from your Google Cloud Desktop app client in Settings, YouTube Account.",
  },
  client_malformed: {
    title: "That Client ID or secret does not look right",
    detail:
      "Copy each value again from Google Cloud Console, without spaces or line breaks.",
  },
  client_invalid: {
    title: "Google did not accept the Client ID or secret",
    detail:
      "Copy both again from Google Cloud Console, APIs and Services, Credentials. The client type must be Desktop app.",
  },
  exchange_failed: {
    title: "Google did not finish the sign-in",
    detail:
      "Sign in again. If it keeps failing, create a new Desktop app client in Google Cloud.",
  },
  scope_missing: {
    title: "YouTube access was not granted",
    detail:
      "Sign in again and tick every box on Google's consent screen, so Backstage can read your channel.",
  },
  data_api_off: {
    title: "The YouTube Data API is off",
    detail:
      "Turn on the YouTube Data API v3 in the Google Cloud project of your Client ID, then sign in again.",
  },
  no_channel: {
    title: "This Google account has no YouTube channel",
    detail:
      "Sign in with the account that owns your channel, or create a channel on YouTube first.",
  },
  store_failed: {
    title: "Could not use the secure storage",
    detail:
      "Backstage could not read or write its secure storage on this computer. Restart Backstage and try again.",
  },
  not_signed_in: {
    title: "No YouTube channel is signed in",
    detail: "Sign in with Google to see your channel.",
  },
  reauth: {
    title: "Your YouTube sign-in has ended",
    detail:
      "It ran out or was removed from your Google account. Sign in again to carry on.",
  },
  revoke_failed: {
    title: "Google did not confirm the sign out",
    detail:
      "Backstage keeps you signed in until Google confirms that its access is removed. Check your connection and try again in a moment.",
  },
  browser_failed: {
    title: "Could not open your browser",
    detail:
      "Backstage needs your default browser for Google's sign-in page. Check it opens links, then try again.",
  },
};

const FALLBACK = {
  title: "The sign-in did not finish",
  detail: "Something went wrong on this computer. Try again.",
};

/** Every code the Rust side can send. */
export const SIGN_IN_CODES = new Set(Object.keys(FAILURES));

/**
 * The code behind a failed sign-in command. A Tauri command that fails
 * rejects with its error string; anything else (a code this build does not
 * know, an Error thrown on this side) counts as `internal`, so no raw text
 * reaches the screen.
 */
export function signInCode(error: unknown): string {
  return typeof error === "string" && SIGN_IN_CODES.has(error)
    ? error
    : "internal";
}

export function describeSignInFailure(code: string | undefined): SignInFailure {
  const key = code ?? "";
  return { code: key || "internal", ...(FAILURES[key] ?? FALLBACK) };
}

/** Google Cloud Console pages the sign-in setup points to. */
export const GOOGLE_CLOUD_LINKS = {
  credentials: "https://console.cloud.google.com/apis/credentials",
  consentScreen: "https://console.cloud.google.com/auth/overview",
  dataApi:
    "https://console.cloud.google.com/apis/library/youtube.googleapis.com",
  analyticsApi:
    "https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com",
} as const;

/** The words of the sign-out confirmation, shared by My Channel and Settings. */
export function signOutConfirmation(channelName: string | null): {
  title: string;
  description: string;
} {
  return {
    title: "Sign out of YouTube?",
    description: `Backstage will forget ${channelName ?? "this channel"} and ask Google to cancel its access. Your videos and thumbnails on YouTube stay as they are.`,
  };
}
