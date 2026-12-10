import {
  type GoogleApi,
  googleFetch,
  problemFromResponse,
  YoutubeApiError,
} from "@/lib/youtube-api-error";
import {
  bestThumbnail,
  parseIsoDuration,
  type RawThumbnails,
} from "@/lib/youtube-parse";

const BASE = "https://www.googleapis.com/youtube/v3";
const UPLOAD_BASE = "https://www.googleapis.com/upload/youtube/v3";

/** A `playlistItems.list` page of the uploads playlist. */
interface RawPlaylistPage {
  nextPageToken?: string;
  items?: {
    snippet: {
      resourceId: { videoId: string };
      title: string;
      description: string;
      publishedAt: string;
      thumbnails: RawThumbnails;
    };
  }[];
}

/** A `videos.list` item, as far as the list reads it. */
interface RawVideo {
  id: string;
  snippet?: {
    title: string;
    description: string;
    publishedAt: string;
    thumbnails: RawThumbnails;
  };
  statistics?: {
    viewCount?: string;
    likeCount?: string;
    commentCount?: string;
  };
  contentDetails?: { duration?: string };
}

/** A GET or POST to a Google API, as JSON; a failure throws its problem. */
async function callJson<T>(
  url: string,
  init: RequestInit,
  api: GoogleApi
): Promise<T> {
  const response = await googleFetch(url, init);
  if (!response.ok) {
    throw await problemFromResponse(response, api);
  }
  const body = await response.json().catch(() => null);
  if (!body || typeof body !== "object") {
    throw new YoutubeApiError("other", { status: response.status });
  }
  return body as T;
}

/** The signed-in channel, as the top of the My Channel page shows it. */
export interface MyChannelOverview {
  id: string;
  title: string;
  /** The `@handle`, or "" when the channel has none. */
  handle: string;
  avatarUrl: string;
  /** `null` when the channel hides its subscriber count. */
  subscriberCount: number | null;
  viewCount: number;
  videoCount: number;
  /** The playlist of the channel's uploads; `null` before a first upload. */
  uploadsPlaylistId: string | null;
}

interface RawChannel {
  id?: string;
  snippet?: {
    title?: string;
    customUrl?: string;
    thumbnails?: RawThumbnails & { default?: { url: string } };
  };
  statistics?: {
    viewCount?: string;
    subscriberCount?: string;
    hiddenSubscriberCount?: boolean;
    videoCount?: string;
  };
  contentDetails?: { relatedPlaylists?: { uploads?: string } };
}

const count = (value: string | undefined): number => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/** A `channels.list` answer read into the overview; no channel throws. */
export function parseChannel(body: {
  items?: RawChannel[];
}): MyChannelOverview {
  const raw = body.items?.[0];
  if (!raw?.id) {
    throw new YoutubeApiError("noChannel");
  }
  const thumbnails = raw.snippet?.thumbnails;
  const avatar =
    thumbnails?.high?.url ??
    thumbnails?.medium?.url ??
    thumbnails?.default?.url ??
    "";
  const stats = raw.statistics;
  return {
    id: raw.id,
    title: raw.snippet?.title ?? "",
    handle: raw.snippet?.customUrl ?? "",
    avatarUrl: avatar.startsWith("https://") ? avatar : "",
    subscriberCount: stats?.hiddenSubscriberCount
      ? null
      : count(stats?.subscriberCount),
    viewCount: count(stats?.viewCount),
    videoCount: count(stats?.videoCount),
    uploadsPlaylistId: raw.contentDetails?.relatedPlaylists?.uploads || null,
  };
}

/** The signed-in channel's overview. */
export async function getMyChannel(
  accessToken: string
): Promise<MyChannelOverview> {
  const url = new URL(`${BASE}/channels`);
  url.searchParams.set("part", "snippet,statistics,contentDetails");
  url.searchParams.set("mine", "true");
  const body = await callJson<{ items?: RawChannel[] }>(
    url.toString(),
    { headers: { Authorization: `Bearer ${accessToken}` } },
    "data"
  );
  return parseChannel(body);
}

export interface MyChannelVideo {
  id: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  publishedAt: string;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  durationSeconds: number;
}

export interface PagedChannelVideos {
  videos: MyChannelVideo[];
  nextPageToken?: string;
}

/** One page of the channel's uploads, newest first, with their stats. */
export async function getMyChannelVideos(
  accessToken: string,
  uploadsPlaylistId: string,
  pageToken?: string,
  maxResults = 50
): Promise<PagedChannelVideos> {
  const authHeader = { Authorization: `Bearer ${accessToken}` };

  const playlistUrl = new URL(`${BASE}/playlistItems`);
  playlistUrl.searchParams.set("part", "snippet");
  playlistUrl.searchParams.set("playlistId", uploadsPlaylistId);
  playlistUrl.searchParams.set("maxResults", String(maxResults));
  if (pageToken) {
    playlistUrl.searchParams.set("pageToken", pageToken);
  }

  let playlistData: RawPlaylistPage;
  try {
    playlistData = await callJson<RawPlaylistPage>(
      playlistUrl.toString(),
      { headers: authHeader },
      "data"
    );
  } catch (error) {
    // A channel that never uploaded has no uploads playlist yet.
    if (error instanceof YoutubeApiError && error.problem === "videoNotFound") {
      return { videos: [] };
    }
    throw error;
  }
  const nextPageToken = playlistData.nextPageToken;
  const playlistItems = playlistData.items ?? [];

  if (playlistItems.length === 0) {
    return { videos: [], nextPageToken };
  }

  const videoIds = playlistItems.map((item) => item.snippet.resourceId.videoId);

  // Full details: statistics and duration.
  const videosUrl = new URL(`${BASE}/videos`);
  videosUrl.searchParams.set("part", "snippet,statistics,contentDetails");
  videosUrl.searchParams.set("id", videoIds.join(","));

  const videosData = await callJson<{ items?: RawVideo[] }>(
    videosUrl.toString(),
    { headers: authHeader },
    "data"
  );

  const detailsMap = new Map(
    (videosData.items ?? []).map((item) => [item.id, item])
  );

  const videos: MyChannelVideo[] = playlistItems
    .map((playlistItem) => {
      const videoId = playlistItem.snippet.resourceId.videoId;
      const detail = detailsMap.get(videoId);
      const snippet = detail?.snippet ?? playlistItem.snippet;
      return {
        id: videoId,
        title: snippet.title ?? "",
        description: snippet.description ?? "",
        thumbnailUrl: bestThumbnail(snippet.thumbnails),
        publishedAt: snippet.publishedAt ?? "",
        viewCount: count(detail?.statistics?.viewCount),
        likeCount: count(detail?.statistics?.likeCount),
        commentCount: count(detail?.statistics?.commentCount),
        durationSeconds: parseIsoDuration(
          detail?.contentDetails?.duration ?? ""
        ),
      };
    })
    .filter((v) => v.title.length > 0);

  return { videos, nextPageToken };
}

/**
 * Sets a video's thumbnail. The image must already be what YouTube takes
 * (JPEG or PNG, at most 2 MB; see lib/youtube-thumbnail-image.ts). Returns
 * the URL YouTube now serves the thumbnail from ("" when it named none).
 */
export async function uploadThumbnail(
  accessToken: string,
  videoId: string,
  imageBlob: Blob
): Promise<{ url: string }> {
  const bytes = new Uint8Array(await imageBlob.arrayBuffer());
  const url = new URL(`${UPLOAD_BASE}/thumbnails/set`);
  url.searchParams.set("videoId", videoId);
  url.searchParams.set("uploadType", "media");

  const data = await callJson<{
    items?: (RawThumbnails & { default?: { url: string } })[];
  }>(
    url.toString(),
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": imageBlob.type || "image/jpeg",
      },
      body: bytes,
    },
    "upload"
  );
  const set = data.items?.[0];
  return { url: bestThumbnail(set) || set?.default?.url || "" };
}
