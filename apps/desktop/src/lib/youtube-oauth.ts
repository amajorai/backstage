// The web view's side of the YouTube sign-in. Every secret stays in Rust
// (`src-tauri/src/youtube_oauth/`): the refresh token and the client secret
// are never sent here, and this file reads and writes no secure storage
// entry. What comes across is the channel's public details, whether an
// OAuth client is saved (and its id, which Settings shows), and a
// short-lived access token for the YouTube calls this side makes.
//
// A failed command rejects with a short code; `signInCode` turns anything
// else into `internal`, so raw text never reaches the screen.

import { invoke } from "@tauri-apps/api/core";
import {
  problemFromSignInCode,
  YoutubeApiError,
} from "@/lib/youtube-api-error";
import { signInCode } from "@/lib/youtube-sign-in";

export interface SignedInChannel {
  id: string;
  name: string;
  thumbnail: string;
}

export interface SignInStatus {
  channel: SignedInChannel | null;
  clientSaved: boolean;
  clientId: string | null;
}

interface RawStatus {
  signed_in: boolean;
  channel_id: string | null;
  channel_name: string | null;
  channel_thumbnail: string | null;
  client_saved: boolean;
  client_id: string | null;
}

/** The `yt_oauth_complete` event: how a sign-in ended. Never a token. */
export interface SignInOutcome {
  success: boolean;
  error: string | null;
  channel_id: string | null;
  channel_name: string | null;
  channel_thumbnail: string | null;
}

export const SIGN_IN_COMPLETE_EVENT = "yt_oauth_complete";

/** A failed sign-in command, carrying only its code. */
export class SignInError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(`YouTube sign-in: ${code}`);
    this.name = "SignInError";
    this.code = code;
  }
}

async function call<T>(
  command: string,
  args?: Record<string, unknown>
): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw new SignInError(signInCode(error));
  }
}

/** The channel's avatar URL, kept only when it is https. */
const httpsOnly = (url: string | null | undefined): string =>
  url?.startsWith("https://") ? url : "";

export function channelFromOutcome(
  outcome: Pick<
    SignInOutcome,
    "channel_id" | "channel_name" | "channel_thumbnail"
  >
): SignedInChannel | null {
  if (!outcome.channel_id) {
    return null;
  }
  return {
    id: outcome.channel_id,
    name: outcome.channel_name ?? "",
    thumbnail: httpsOnly(outcome.channel_thumbnail),
  };
}

export async function getSignInStatus(): Promise<SignInStatus> {
  const raw = await call<RawStatus>("youtube_oauth_status");
  return {
    channel: raw.signed_in ? channelFromOutcome(raw) : null,
    clientSaved: raw.client_saved,
    clientId: raw.client_saved ? raw.client_id : null,
  };
}

/** Saves the OAuth client from Settings. The secret goes one way only. */
export async function saveOAuthClient(
  clientId: string,
  clientSecret: string
): Promise<void> {
  await call("youtube_oauth_save_client", { clientId, clientSecret });
}

export async function forgetOAuthClient(): Promise<void> {
  await call("youtube_oauth_forget_client");
}

/** Starts a sign-in; returns Google's consent page URL for the browser. */
export async function startSignIn(): Promise<string> {
  return await call<string>("youtube_oauth_initiate");
}

/**
 * Ends the waiting sign-in. Resolves true when Rust had already stored it
 * before the cancel landed: the channel is signed in after all.
 */
export async function cancelSignIn(): Promise<boolean> {
  return (await call<boolean>("youtube_oauth_cancel")) === true;
}

/** Revokes the grant at Google and removes the sign-in. */
export async function signOut(): Promise<void> {
  await call("youtube_oauth_sign_out");
}

/**
 * A current access token. A failure throws the `YoutubeApiError` the page
 * explains (`signin` when the sign-in is gone).
 */
export async function getAccessToken(fresh = false): Promise<string> {
  try {
    const token = await invoke<{ access_token: string }>(
      "youtube_access_token",
      { fresh }
    );
    return token.access_token;
  } catch (error) {
    throw problemFromSignInCode(signInCode(error));
  }
}

/**
 * Runs a YouTube call with an access token. When YouTube refuses the token
 * (it was cut short before its time), it asks Rust for a new one and tries
 * once more.
 */
export async function withAccessToken<T>(
  run: (accessToken: string) => Promise<T>
): Promise<T> {
  try {
    return await run(await getAccessToken());
  } catch (error) {
    const refused =
      error instanceof YoutubeApiError &&
      error.problem === "signin" &&
      error.status === 401;
    if (!refused) {
      throw error;
    }
    return await run(await getAccessToken(true));
  }
}
