// Stand-ins for the My Channel page in the whole-app harness: the
// youtube_oauth commands (sign-in status, a short-lived access token, sign
// in and out, the saved OAuth client), the YouTube Data API calls the page
// makes, the thumbnail upload and the YouTube Analytics API. Nothing here is
// a real token or client; the commands never hand the web view a refresh
// token or the client secret, like the real ones. The Analytics stand-in
// refuses metrics the real API does not have, with the real API's message.
// URL switches:
//   ?yt=off            signed out, client saved; Sign in completes after 2 s
//   ?yt=noclient       signed out, no OAuth client saved
//   ?yt=signingin      signed out; a started sign-in never completes
//   ?yt=quota          the Data API answers 403 quotaExceeded
//   ?yt=revoked        the sign-in was revoked (the token command says reauth)
//   ?yt=apioff         the YouTube Data API is off in the Cloud project
//   ?yt=nochannel      the Google account has no YouTube channel
//   ?yt=analyticsfail  Analytics answers 403 (the account lost access)
//   ?yt=analyticsoff   the YouTube Analytics API is off in the Cloud project
//   ?yt=uploadfail     the thumbnail upload answers 403 (unverified channel)

import { emit } from "@tauri-apps/api/event";
import { titleCard } from "./mock-images";

type Row = Record<string, unknown>;
type Answer = { value: unknown } | undefined;

const params = new URLSearchParams(window.location.search);
const mode = params.get("yt");
const value = (v: unknown): Answer => ({ value: v });
/** A rejected command, the way Tauri hands a command's Err to JS. */
const failure = (code: string): Answer => ({ value: Promise.reject(code) });

const CHANNEL = {
  channel_id: "UC_harness_channel",
  channel_name: "Backstage Harness Channel",
  channel_thumbnail: null as string | null,
};
const CLIENT_ID = "000000000000-harnessfakeclient.apps.googleusercontent.com";
const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;

const SIGNED_OUT_MODES = new Set(["off", "noclient", "signingin"]);
const session = {
  signedIn: !SIGNED_OUT_MODES.has(mode ?? ""),
  clientSaved: mode !== "noclient",
  pending: null as ReturnType<typeof setTimeout> | null,
};

const TITLES = [
  "I rebuilt my desk setup for 2027",
  "Ten thumbnail mistakes I made this year",
  "How we edit a video in one afternoon",
  "Testing every budget microphone",
  "The camera settings I actually use",
  "Behind the scenes of our biggest launch",
  "Answering your editing questions",
  "A week of filming in Singapore",
  "Lighting a small room on a budget",
  "Why my first 100 videos flopped",
  "Colour grading for beginners",
  "My upload checklist, start to finish",
];
const PAGE_SIZE = 9;

const videoId = (index: number): string =>
  `vid${String(index).padStart(3, "0")}`;
const thumbs = new Map<string, string>();
const thumbFor = (index: number): string => {
  const id = videoId(index);
  let url = thumbs.get(id);
  if (!url) {
    url = titleCard(TITLES[index] ?? id);
    thumbs.set(id, url);
  }
  return url;
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const apiError = (status: number, message: string, reason: string): Response =>
  json(
    { error: { code: status, message, errors: [{ message, reason }] } },
    status
  );

const serviceOff = (service: string): Response =>
  json(
    {
      error: {
        code: 403,
        message:
          "The API has not been used in project 0 before or it is disabled.",
        status: "PERMISSION_DENIED",
        errors: [{ reason: "accessNotConfigured" }],
        details: [
          {
            reason: "SERVICE_DISABLED",
            metadata: {
              service,
              activationUrl: `https://console.developers.google.com/apis/api/${service}/overview?project=0`,
            },
          },
        ],
      },
    },
    403
  );

const snippetFor = (index: number) => ({
  title: TITLES[index] ?? videoId(index),
  description: "",
  publishedAt: new Date(Date.UTC(2026, 10, 30 - index * 3)).toISOString(),
  thumbnails: { high: { url: thumbFor(index), width: 1280, height: 720 } },
  resourceId: { videoId: videoId(index) },
});

/** Metrics the real Analytics API v2 has for a channel video report. */
const KNOWN_METRICS = new Set([
  "views",
  "estimatedMinutesWatched",
  "averageViewDuration",
  "averageViewPercentage",
  "likes",
  "dislikes",
  "comments",
  "shares",
  "subscribersGained",
  "subscribersLost",
]);

const seeded = (text: string): number => {
  let sum = 7;
  for (const char of text) {
    sum = (sum * 33 + char.charCodeAt(0)) % 100_003;
  }
  return sum;
};

const analyticsReport = (url: URL): Response => {
  if (mode === "analyticsfail") {
    return apiError(403, "Forbidden", "forbidden");
  }
  if (mode === "analyticsoff") {
    return serviceOff("youtubeanalytics.googleapis.com");
  }
  const metrics = (url.searchParams.get("metrics") ?? "").split(",");
  const unknown = metrics.find((metric) => !KNOWN_METRICS.has(metric));
  if (unknown) {
    return apiError(
      400,
      `Unknown identifier (${unknown}) given in field parameters.metrics.`,
      "badRequest"
    );
  }
  const filter = url.searchParams.get("filters") ?? "";
  const seed = seeded(filter);
  const dimension = url.searchParams.get("dimensions");
  // The real answer names every column, dimension first, as the page reads it.
  const columnHeaders = [...(dimension ? [dimension] : []), ...metrics].map(
    (name) => ({ name })
  );
  const metricValue = (metric: string, scale: number): number => {
    const base = ((seed % 900) + 100) * scale;
    switch (metric) {
      case "averageViewDuration":
        return 120 + (seed % 200);
      case "averageViewPercentage":
        return 35 + (seed % 40) + 0.5;
      case "estimatedMinutesWatched":
        return Math.round(base * 2.4);
      case "likes":
        return Math.round(base / 18);
      case "subscribersGained":
        return Math.round(base / 60);
      default:
        return Math.round(base);
    }
  };
  if (dimension === "day") {
    const start = new Date(`${url.searchParams.get("startDate")}T00:00:00Z`);
    const end = new Date(`${url.searchParams.get("endDate")}T00:00:00Z`);
    const rows: unknown[][] = [];
    for (
      let day = start;
      day <= end;
      day = new Date(day.getTime() + 86_400_000)
    ) {
      const wave = 0.6 + 0.4 * Math.sin(day.getTime() / 86_400_000 / 3);
      rows.push([
        day.toISOString().slice(0, 10),
        ...metrics.map((metric) =>
          Math.round(metricValue(metric, 0.05) * wave)
        ),
      ]);
    }
    return json({ kind: "youtubeAnalytics#resultTable", columnHeaders, rows });
  }
  const days =
    (Date.parse(url.searchParams.get("endDate") ?? "") -
      Date.parse(url.searchParams.get("startDate") ?? "")) /
    86_400_000;
  return json({
    kind: "youtubeAnalytics#resultTable",
    columnHeaders,
    rows: [metrics.map((metric) => metricValue(metric, Math.max(1, days / 7)))],
  });
};

/** Every upload the stand-in accepted or refused, for checks from a script. */
const uploads: {
  videoId: string;
  type: string;
  bytes: number;
  status: number;
}[] = [];
(window as unknown as Record<string, unknown>).__thumbnailUploads = uploads;

const thumbnailUpload = async (
  url: URL,
  init?: RequestInit
): Promise<Response> => {
  const headers = new Headers(init?.headers);
  const type = headers.get("content-type") ?? "";
  const body = init?.body as Uint8Array | undefined;
  const bytes = body?.byteLength ?? 0;
  const id = url.searchParams.get("videoId") ?? "";
  let response: Response;
  if (mode === "uploadfail") {
    response = apiError(
      403,
      "The authenticated user doesnt have permissions to upload and set custom video thumbnails.",
      "forbidden"
    );
  } else if (!(type === "image/jpeg" || type === "image/png")) {
    response = apiError(
      400,
      "The provided image content is invalid.",
      "invalidImage"
    );
  } else if (bytes > MAX_THUMBNAIL_BYTES) {
    response = apiError(
      413,
      "The thumbnail image file you provided is too large.",
      "mediaBodyTooLarge"
    );
  } else {
    // The real answer is one thumbnail set in the same shape as a video's.
    const blob = new Blob([body ?? new Uint8Array()], { type });
    const reader = new FileReader();
    const dataUrl = await new Promise<string>((resolve) => {
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    });
    response = json({
      items: [{ default: { url: dataUrl }, high: { url: dataUrl } }],
    });
  }
  uploads.push({ videoId: id, type, bytes, status: response.status });
  return response;
};

const dataApi = (url: URL): Response => {
  if (mode === "quota") {
    return apiError(
      403,
      "The request cannot be completed because you have exceeded your quota.",
      "quotaExceeded"
    );
  }
  if (mode === "apioff") {
    return serviceOff("youtube.googleapis.com");
  }
  const path = url.pathname.replace("/youtube/v3/", "");
  if (path === "channels") {
    if (mode === "nochannel") {
      return json({ kind: "youtube#channelListResponse", items: [] });
    }
    return json({
      items: [
        {
          id: CHANNEL.channel_id,
          snippet: {
            title: CHANNEL.channel_name,
            customUrl: "@backstageharness",
            thumbnails: { default: { url: thumbFor(0) } },
          },
          statistics: {
            subscriberCount: "48200",
            hiddenSubscriberCount: false,
            viewCount: "3920000",
            videoCount: String(TITLES.length),
          },
          contentDetails: { relatedPlaylists: { uploads: "UU_harness" } },
        },
      ],
    });
  }
  if (path === "playlistItems") {
    const page = Number(url.searchParams.get("pageToken") ?? "0");
    const start = page * PAGE_SIZE;
    const indexes = TITLES.map((_, index) => index).slice(
      start,
      start + PAGE_SIZE
    );
    const next =
      start + PAGE_SIZE < TITLES.length ? String(page + 1) : undefined;
    return json({
      items: indexes.map((index) => ({ snippet: snippetFor(index) })),
      ...(next ? { nextPageToken: next } : {}),
    });
  }
  if (path === "videos") {
    const ids = (url.searchParams.get("id") ?? "").split(",");
    return json({
      items: ids.map((id) => {
        const index = Number(id.slice(3));
        return {
          id,
          snippet: snippetFor(index),
          statistics: {
            viewCount: String(1200 * (index + 3)),
            likeCount: String(90 * (index + 2)),
            commentCount: String(12 * (index + 1)),
          },
          contentDetails: { duration: `PT${8 + index}M${(index * 7) % 60}S` },
        };
      }),
    });
  }
  return apiError(404, "Not Found", "notFound");
};

const realFetch = window.fetch.bind(window);

/** Answers YouTube calls from memory; every other request goes out as usual. */
export const installChannelFetch = (): void => {
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = input instanceof Request ? input.url : String(input);
    if (!raw.startsWith("https://")) {
      return realFetch(input, init);
    }
    const url = new URL(raw);
    if (url.host === "youtubeanalytics.googleapis.com") {
      return analyticsReport(url);
    }
    if (
      url.host === "www.googleapis.com" &&
      url.pathname.startsWith("/upload/youtube/v3/thumbnails/set")
    ) {
      return await thumbnailUpload(url, init);
    }
    if (
      url.host === "www.googleapis.com" &&
      url.pathname.startsWith("/youtube/v3/")
    ) {
      return dataApi(url);
    }
    return realFetch(input, init);
  };
};

const history: Row[] = [];
const WHITESPACE = /\s+/g;

const status = () => ({
  signed_in: session.signedIn,
  ...(session.signedIn
    ? CHANNEL
    : { channel_id: null, channel_name: null, channel_thumbnail: null }),
  client_saved: session.clientSaved,
  client_id: session.clientSaved ? CLIENT_ID : null,
});

/** The youtube_oauth commands; undefined for any other command. */
const oauthCommand = (cmd: string, record: Row): Answer => {
  switch (cmd) {
    case "youtube_oauth_status":
      return value(status());
    case "youtube_access_token":
      if (!session.signedIn) {
        return failure("not_signed_in");
      }
      if (mode === "revoked") {
        return failure("reauth");
      }
      return value({
        access_token: "harness-access-token-not-real",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      });
    case "youtube_oauth_initiate": {
      if (!session.clientSaved) {
        return failure("client_missing");
      }
      if (session.pending) {
        clearTimeout(session.pending);
      }
      if (mode !== "signingin") {
        session.pending = setTimeout(() => {
          session.pending = null;
          session.signedIn = true;
          emit("yt_oauth_complete", { success: true, error: null, ...CHANNEL });
        }, 2000);
      }
      return value(
        "https://accounts.google.com/o/oauth2/v2/auth?client_id=harness&state=harness"
      );
    }
    case "youtube_oauth_cancel":
      if (session.pending) {
        clearTimeout(session.pending);
      }
      session.pending = null;
      // Whether the sign-in was stored before the cancel landed: here it
      // never is, the timer above is the only thing that stores it.
      return value(false);
    case "youtube_oauth_sign_out":
      session.signedIn = false;
      return value(null);
    case "youtube_oauth_save_client": {
      const id = String(record.clientId ?? "").trim();
      const secret = String(record.clientSecret ?? "").trim();
      if (!(id && secret)) {
        return failure("client_missing");
      }
      session.clientSaved = true;
      return value(null);
    }
    case "youtube_oauth_forget_client":
      session.clientSaved = false;
      return value(null);
    default:
      return undefined;
  }
};

/** Commands the My Channel stand-ins answer; undefined means "not mine". */
export const channelCommand = (cmd: string, record: Row): Answer => {
  const oauth = oauthCommand(cmd, record);
  if (oauth) {
    return oauth;
  }
  const sql = String(record.query ?? "").replace(WHITESPACE, " ");
  if (!sql.includes("yt_thumbnail_history")) {
    return undefined;
  }
  const values = (record.values as unknown[]) ?? [];
  if (cmd === "plugin:sql|execute" && sql.startsWith("INSERT")) {
    const [id, videoIdValue, thumbnailUrl, projectId, uploadedAt] = values;
    history.push({
      id,
      videoId: videoIdValue,
      thumbnailUrl,
      projectId,
      note: null,
      uploadedAt,
    });
    return value([1, 1]);
  }
  if (cmd === "plugin:sql|select") {
    return value(
      history
        .filter((row) => row.videoId === values[0])
        .sort((a, b) => Number(b.uploadedAt) - Number(a.uploadedAt))
    );
  }
  return value([0, 0]);
};
