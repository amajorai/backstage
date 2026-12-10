// What went wrong in a call to a Google API (YouTube Data, YouTube Analytics,
// the thumbnail upload or the token refresh), sorted into the few cases the
// My Channel page can explain and act on. The page shows these words, never
// the raw message Google sent back. Pure, so it is unit-tested
// (`__tests__/youtube-api-error.test.ts`).

export type YoutubeProblem =
  /** The sign-in ran out or was taken back: sign in again. */
  | "signin"
  /** The sign-in lacks a permission (a box left unticked): sign in again. */
  | "scope"
  /** The YouTube Data API v3 is off in the user's Google Cloud project. */
  | "dataApiOff"
  /** The YouTube Analytics API is off in the user's Google Cloud project. */
  | "analyticsApiOff"
  /** The daily YouTube quota of the Google Cloud project is used up. */
  | "quota"
  /** The channel may not set custom thumbnails (not verified by phone). */
  | "thumbnailsNotAllowed"
  /** YouTube refused the image (format, size). */
  | "imageInvalid"
  /** The video is gone or belongs to another channel. */
  | "videoNotFound"
  /** The signed-in Google account has no YouTube channel. */
  | "noChannel"
  /** YouTube refused the request for this account (a plain 403). */
  | "forbidden"
  /** No answer from Google (offline, DNS, firewall). */
  | "offline"
  | "other";

export class YoutubeApiError extends Error {
  readonly problem: YoutubeProblem;
  readonly status: number;
  /** Google's own reason code (`accessNotConfigured`), safe to log. */
  readonly reason: string;
  /** Where to turn the API on, when Google named the exact page. */
  readonly activationUrl: string | null;

  constructor(
    problem: YoutubeProblem,
    options: {
      status?: number;
      reason?: string;
      activationUrl?: string | null;
    } = {}
  ) {
    super(`YouTube problem: ${problem}`);
    this.name = "YoutubeApiError";
    this.problem = problem;
    this.status = options.status ?? 0;
    this.reason = options.reason ?? "";
    this.activationUrl = options.activationUrl ?? null;
  }
}

/** Which API a request went to, for "turn on the API" and 403 meanings. */
export type GoogleApi = "data" | "analytics" | "upload";

interface GoogleErrorBody {
  error?: {
    code?: number;
    status?: string;
    errors?: { reason?: string }[];
    details?: {
      reason?: string;
      metadata?: { activationUrl?: string; service?: string };
    }[];
  };
}

const SERVICE_OFF_REASONS = new Set([
  "accessNotConfigured",
  "SERVICE_DISABLED",
]);
const SCOPE_REASONS = new Set([
  "insufficientPermissions",
  "ACCESS_TOKEN_SCOPE_INSUFFICIENT",
]);
const QUOTA_REASONS = new Set([
  "quotaExceeded",
  "dailyLimitExceeded",
  "rateLimitExceeded",
  "userRateLimitExceeded",
  "RATE_LIMIT_EXCEEDED",
]);
const IMAGE_REASONS = new Set([
  "invalidImage",
  "mediaBodyTooLarge",
  "uploadLimitExceeded",
]);
const CONSOLE_HOSTS = new Set([
  "console.developers.google.com",
  "console.cloud.google.com",
]);

/** Google's activation link, kept only when it really is a Cloud Console page. */
function consoleUrl(raw: string | undefined): string | null {
  if (!raw) {
    return null;
  }
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && CONSOLE_HOSTS.has(url.hostname)
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/** Sorts one Google error answer into a problem. */
export function problemFromBody(
  status: number,
  body: unknown,
  api: GoogleApi
): YoutubeApiError {
  const error = (body as GoogleErrorBody | null)?.error;
  const reasons = [
    ...(error?.errors ?? []).map((entry) => entry.reason ?? ""),
    ...(error?.details ?? []).map((entry) => entry.reason ?? ""),
  ].filter(Boolean);
  const reason = reasons[0] ?? error?.status ?? "";
  const has = (set: Set<string>) => reasons.some((r) => set.has(r));
  const make = (problem: YoutubeProblem, activationUrl?: string | null) =>
    new YoutubeApiError(problem, { status, reason, activationUrl });

  if (has(SERVICE_OFF_REASONS)) {
    const detail = error?.details?.find((d) => d.metadata?.activationUrl);
    const service = detail?.metadata?.service ?? "";
    const analytics =
      service.startsWith("youtubeanalytics") ||
      (!service && api === "analytics");
    return make(
      analytics ? "analyticsApiOff" : "dataApiOff",
      consoleUrl(detail?.metadata?.activationUrl)
    );
  }
  if (has(SCOPE_REASONS)) {
    return make("scope");
  }
  if (has(QUOTA_REASONS) || status === 429) {
    return make("quota");
  }
  if (status === 401) {
    return make("signin");
  }
  if (has(IMAGE_REASONS) || status === 413) {
    return make("imageInvalid");
  }
  if (reasons.includes("videoNotFound") || status === 404) {
    return make("videoNotFound");
  }
  if (api === "upload" && status === 403) {
    // thumbnails.set answers a plain "forbidden" when the channel may not
    // use custom thumbnails (it is not verified by phone).
    return make("thumbnailsNotAllowed");
  }
  if (status === 403) {
    // Most often the signed-in Google account is not the one that owns the
    // channel, or it lost access to the channel's data.
    return make("forbidden");
  }
  return make("other");
}

/** Reads a failed response into a problem (the body may not be JSON). */
export async function problemFromResponse(
  response: Response,
  api: GoogleApi
): Promise<YoutubeApiError> {
  const body = await response.json().catch(() => null);
  return problemFromBody(response.status, body, api);
}

/** `fetch`, with a network failure turned into the "offline" problem. */
export async function googleFetch(
  url: string,
  init: RequestInit
): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new YoutubeApiError("offline");
  }
}

/**
 * The problem behind a failed `youtube_access_token` call (its code, see
 * `lib/youtube-sign-in.ts`): a sign-in that is gone or missing means signing
 * in again, the rest is the connection or this computer.
 */
export function problemFromSignInCode(code: string): YoutubeApiError {
  switch (code) {
    case "reauth":
    case "not_signed_in":
    case "client_missing":
      return new YoutubeApiError("signin", { reason: code });
    case "offline":
      return new YoutubeApiError("offline", { reason: code });
    default:
      return new YoutubeApiError("other", { reason: code });
  }
}

/** The problem behind any error a YouTube call threw. */
export function problemOf(error: unknown): YoutubeProblem {
  return error instanceof YoutubeApiError ? error.problem : "other";
}

/** Words for a problem: a short title and one plain sentence on what to do. */
export function describeProblem(problem: YoutubeProblem): {
  title: string;
  detail: string;
} {
  switch (problem) {
    case "signin":
      return {
        title: "Your YouTube sign-in has ended",
        detail:
          "It ran out or was removed from your Google account. Sign in again to carry on.",
      };
    case "scope":
      return {
        title: "Backstage is missing a permission",
        detail:
          "Sign in to YouTube again and tick every box Google shows, so Backstage can read your videos, their analytics and set thumbnails.",
      };
    case "dataApiOff":
      return {
        title: "The YouTube Data API is off",
        detail:
          "Turn on the YouTube Data API v3 in the Google Cloud project your sign-in uses, then try again.",
      };
    case "analyticsApiOff":
      return {
        title: "The YouTube Analytics API is off",
        detail:
          "Turn on the YouTube Analytics API in the Google Cloud project your sign-in uses, wait a minute, then try again.",
      };
    case "quota":
      return {
        title: "YouTube's daily limit is used up",
        detail:
          "Your Google Cloud project has used its YouTube quota for today. It resets at midnight Pacific Time.",
      };
    case "thumbnailsNotAllowed":
      return {
        title: "YouTube does not allow custom thumbnails on this channel yet",
        detail:
          "Verify your channel by phone at youtube.com/verify, then upload again.",
      };
    case "imageInvalid":
      return {
        title: "YouTube refused this image",
        detail: "Use a JPEG or PNG image, ideally 1280 by 720 pixels.",
      };
    case "videoNotFound":
      return {
        title: "This video is not on your channel any more",
        detail: "Refresh the list to see your current videos.",
      };
    case "noChannel":
      return {
        title: "This Google account has no YouTube channel",
        detail:
          "Sign in with the account that owns your channel, or create a channel on YouTube first.",
      };
    case "forbidden":
      return {
        title: "YouTube did not allow this",
        detail:
          "The Google account you signed in with may not have access to this channel's data. Sign in with the account that owns the channel, or try again later.",
      };
    case "offline":
      return {
        title: "Could not reach YouTube",
        detail: "Check your internet connection and try again.",
      };
    default:
      return {
        title: "YouTube did not answer as expected",
        detail: "Try again in a moment.",
      };
  }
}

/** Google Cloud Console page to turn an API on, for the "api off" problems. */
export function enableApiUrl(error: unknown): string | null {
  const problem = problemOf(error);
  if (problem !== "dataApiOff" && problem !== "analyticsApiOff") {
    return null;
  }
  if (error instanceof YoutubeApiError && error.activationUrl) {
    return error.activationUrl;
  }
  return problem === "analyticsApiOff"
    ? "https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com"
    : "https://console.cloud.google.com/apis/library/youtube.googleapis.com";
}
