// Asks YouTube about pasted links: title and length of a video, and the
// videos of a playlist or channel. With the user's own YouTube key that goes
// through the YouTube Data API; without one only titles can be asked. Each
// link gets its own answer, so a broken one never stops the others.

import {
  googleFetch,
  problemFromResponse,
  YoutubeApiError,
} from "@/lib/youtube-api-error";
import { parseIsoDuration } from "@/lib/youtube-parse";
import { getYoutubeApiKey } from "@/lib/youtube-store";
import {
  type ChannelName,
  isVideoId,
  type PastedLink,
} from "@/studio/references/links/parse-links";

const API = "https://www.googleapis.com/youtube/v3";
const OEMBED = "https://www.youtube.com/oembed";
/** What one call of the API can answer. */
const PAGE = 50;
/** As many videos of a playlist are looked at to find the most watched. */
const MAX_PLAYLIST_VIDEOS = 200;
const OEMBED_AT_ONCE = 5;
const MAX_TITLE_LENGTH = 200;

/** The most videos one list can add in one go. */
export const MAX_FROM_LIST = PAGE;

export interface FoundVideo {
  videoId: string;
  title: string;
  durationMs?: number;
  views?: number;
  /** Why Gemini cannot watch it; it can still be added with its file. */
  note?: string;
  /** Unlisted or private: its link is never sent to Gemini by itself. */
  hidden?: true;
  /** Why it cannot be added at all. */
  problem?: string;
}

/** `newest` is the order of the list itself for a playlist. */
export type ListOrder = "newest" | "most-watched";

export type ListLink = Extract<PastedLink, { kind: "playlist" | "channel" }>;

export interface FoundList {
  title: string;
  videos: FoundVideo[];
}

/** A sentence for the user about a list or the whole lookup. */
export class LookUpError extends Error {
  /** The YouTube key is missing or refused: the user can change it. */
  readonly needsKey: boolean;

  constructor(message: string, needsKey = false) {
    super(message);
    this.name = "LookUpError";
    this.needsKey = needsKey;
  }
}

export const NO_YOUTUBE_KEY =
  "Playlists and channels need your own YouTube key.";

const GONE = "YouTube does not know this video. It may be private or deleted.";
const UNLISTED =
  "Unlisted. Gemini only watches public videos, so add the file.";
const PRIVATE = "Private. Gemini only watches public videos, so add the file.";
const LIVE = "Live right now. Add it once the stream has ended.";
const UPCOMING = "Not out yet.";

/** Google refuses a wrong key with a plain "bad request". */
const isKeyRefusal = ({ status, reason, problem }: YoutubeApiError): boolean =>
  problem === "signin" ||
  (status === 400 &&
    (reason === "badRequest" ||
      reason === "keyInvalid" ||
      reason === "API_KEY_INVALID" ||
      reason === "INVALID_ARGUMENT"));

/** What went wrong, in words for links instead of for My Channel. */
export const lookUpProblem = (error: unknown): LookUpError => {
  if (error instanceof LookUpError) {
    return error;
  }
  if (!(error instanceof YoutubeApiError)) {
    return new LookUpError("YouTube did not answer as expected. Try again.");
  }
  if (isKeyRefusal(error)) {
    return new LookUpError("Google did not accept your YouTube key.", true);
  }
  switch (error.problem) {
    case "quota":
      return new LookUpError(
        "Your YouTube key has reached its limit for today. It starts again at midnight Pacific Time."
      );
    case "dataApiOff":
      return new LookUpError(
        "The YouTube Data API v3 is off in the Google Cloud project of your key. Turn it on there and try again.",
        true
      );
    case "forbidden":
      return new LookUpError(
        "YouTube does not show this to your key. The list may be private, or the key may not be allowed to use the YouTube Data API.",
        true
      );
    case "videoNotFound":
      return new LookUpError(
        "YouTube does not know this list. It may be private or deleted."
      );
    case "offline":
      return new LookUpError(
        "YouTube could not be reached. Check your internet connection."
      );
    default:
      return new LookUpError("YouTube did not answer as expected. Try again.");
  }
};

interface RawVideo {
  id?: unknown;
  snippet?: { title?: unknown; liveBroadcastContent?: unknown };
  contentDetails?: { duration?: unknown };
  status?: { privacyStatus?: unknown };
  statistics?: { viewCount?: unknown };
}

interface RawPage<T> {
  items?: T[];
  nextPageToken?: string;
}

const api = async <T>(
  path: string,
  params: Record<string, string>,
  key: string,
  signal?: AbortSignal
): Promise<RawPage<T>> => {
  const query = new URLSearchParams({ ...params, key });
  const response = await googleFetch(`${API}/${path}?${query}`, { signal });
  signal?.throwIfAborted();
  if (!response.ok) {
    throw await problemFromResponse(response, "data");
  }
  const page: unknown = await response.json().catch(() => null);
  if (typeof page !== "object" || page === null) {
    throw new YoutubeApiError("other");
  }
  return page as RawPage<T>;
};

const itemsOf = <T>({ items }: RawPage<T>): T[] =>
  Array.isArray(items) ? items : [];

const textOf = (value: unknown): string =>
  typeof value === "string" ? value.trim().slice(0, MAX_TITLE_LENGTH) : "";

const problemOfVideo = (raw: RawVideo): Partial<FoundVideo> => {
  const live = raw.snippet?.liveBroadcastContent;
  if (live === "live" || live === "upcoming") {
    return { problem: live === "live" ? LIVE : UPCOMING };
  }
  switch (raw.status?.privacyStatus) {
    case "unlisted":
      return { note: UNLISTED, hidden: true };
    case "private":
      return { note: PRIVATE, hidden: true };
    default:
      return {};
  }
};

const readVideo = (raw: RawVideo): FoundVideo | null => {
  if (typeof raw.id !== "string" || !isVideoId(raw.id)) {
    return null;
  }
  const duration = raw.contentDetails?.duration;
  const durationMs =
    typeof duration === "string" ? parseIsoDuration(duration) * 1000 : 0;
  const views = Number(raw.statistics?.viewCount ?? Number.NaN);
  return {
    videoId: raw.id,
    title: textOf(raw.snippet?.title) || "YouTube video",
    ...(durationMs > 0 ? { durationMs } : {}),
    ...(Number.isFinite(views) ? { views } : {}),
    ...problemOfVideo(raw),
  };
};

/** Videos by id. Ids YouTube does not know are missing in the answer. */
const videosByKey = async (
  ids: readonly string[],
  key: string,
  signal?: AbortSignal
): Promise<Map<string, FoundVideo>> => {
  const found = new Map<string, FoundVideo>();
  for (let at = 0; at < ids.length; at += PAGE) {
    const page = await api<RawVideo>(
      "videos",
      {
        part: "snippet,contentDetails,status,statistics",
        id: ids.slice(at, at + PAGE).join(","),
        maxResults: String(PAGE),
      },
      key,
      signal
    );
    for (const raw of itemsOf(page)) {
      const video = readVideo(raw);
      if (video) {
        found.set(video.videoId, video);
      }
    }
  }
  return found;
};

const videoWithoutKey = async (
  videoId: string,
  signal?: AbortSignal
): Promise<FoundVideo> => {
  const unknown = { videoId, title: `YouTube video ${videoId}` };
  const page = encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`);
  let response: Response;
  try {
    response = await fetch(`${OEMBED}?format=json&url=${page}`, { signal });
  } catch {
    // Also when it took too long: the other titles are kept.
    return { ...unknown, note: "YouTube could not be reached for its title." };
  }
  if (response.status === 404 || response.status === 400) {
    return { ...unknown, problem: GONE };
  }
  if (!response.ok) {
    // Also the answer for a public video that may not be embedded.
    return { ...unknown, note: "YouTube does not tell its title." };
  }
  const answer: unknown = await response.json().catch(() => null);
  const title =
    typeof answer === "object" && answer !== null && "title" in answer
      ? textOf(answer.title)
      : "";
  return { videoId, title: title || unknown.title };
};

export interface FoundVideos {
  videos: FoundVideo[];
  hasKey: boolean;
  /** Why lengths are missing although there is a key. */
  notice: LookUpError | null;
}

/** Title, and with a key also length, of each video, in the order of `ids`. */
export const lookUpVideos = async (
  ids: readonly string[],
  signal?: AbortSignal
): Promise<FoundVideos> => {
  const key = await getYoutubeApiKey();
  let notice: LookUpError | null = null;
  if (key && ids.length > 0) {
    try {
      const found = await videosByKey(ids, key, signal);
      return {
        videos: ids.map(
          (videoId) =>
            found.get(videoId) ?? {
              videoId,
              title: `YouTube video ${videoId}`,
              problem: GONE,
            }
        ),
        hasKey: true,
        notice,
      };
    } catch (error) {
      signal?.throwIfAborted();
      notice = lookUpProblem(error);
    }
  }
  const videos: FoundVideo[] = [];
  for (let at = 0; at < ids.length; at += OEMBED_AT_ONCE) {
    videos.push(
      ...(await Promise.all(
        ids
          .slice(at, at + OEMBED_AT_ONCE)
          .map((videoId) => videoWithoutKey(videoId, signal))
      ))
    );
  }
  return { videos, hasKey: Boolean(key), notice };
};

/** The ids in a playlist, in its own order. */
const idsInPlaylist = async (
  playlistId: string,
  most: number,
  key: string,
  signal?: AbortSignal
): Promise<string[]> => {
  const ids = new Set<string>();
  let pageToken: string | undefined;
  do {
    const page = await api<{ contentDetails?: { videoId?: unknown } }>(
      "playlistItems",
      {
        part: "contentDetails",
        playlistId,
        maxResults: String(PAGE),
        ...(pageToken ? { pageToken } : {}),
      },
      key,
      signal
    );
    for (const { contentDetails } of itemsOf(page)) {
      const id = contentDetails?.videoId;
      if (typeof id === "string" && isVideoId(id)) {
        ids.add(id);
      }
    }
    pageToken = page.nextPageToken;
  } while (pageToken && ids.size < most);
  return [...ids].slice(0, most);
};

/** The videos that can be added, in the order of `ids`. */
const usableVideos = async (
  ids: readonly string[],
  key: string,
  signal?: AbortSignal
): Promise<FoundVideo[]> => {
  const found = await videosByKey(ids, key, signal);
  return ids.flatMap((id) => {
    const video = found.get(id);
    // A list often holds videos that are gone: they are left out.
    return video && !video.problem && !video.note ? [video] : [];
  });
};

interface RawChannel {
  id?: unknown;
  snippet?: { title?: unknown };
  contentDetails?: { relatedPlaylists?: { uploads?: unknown } };
}

/** How the API can be asked for a name, best way first. */
const channelQueries = ({
  by,
  value,
}: ChannelName): Record<string, string>[] => {
  switch (by) {
    case "id":
      return [{ id: value }];
    case "handle":
      return [{ forHandle: value }];
    default:
      // Old names mostly became the handle; some are still the user name.
      return by === "custom"
        ? [{ forHandle: value }, { forUsername: value }]
        : [{ forUsername: value }, { forHandle: value }];
  }
};

const findChannel = async (
  channel: ChannelName,
  key: string,
  signal?: AbortSignal
): Promise<{ id: string; title: string; uploads: string }> => {
  for (const query of channelQueries(channel)) {
    const page = await api<RawChannel>(
      "channels",
      { part: "snippet,contentDetails", ...query },
      key,
      signal
    );
    const [raw] = itemsOf(page);
    const id = raw?.id;
    const uploads = raw?.contentDetails?.relatedPlaylists?.uploads;
    if (typeof id === "string" && typeof uploads === "string") {
      return {
        id,
        uploads,
        title: textOf(raw?.snippet?.title) || channel.value,
      };
    }
  }
  throw new LookUpError("YouTube does not know this channel.");
};

const mostWatchedIds = async (
  channelId: string,
  key: string,
  signal?: AbortSignal
): Promise<string[]> => {
  const page = await api<{ id?: { videoId?: unknown } }>(
    "search",
    {
      part: "id",
      channelId,
      type: "video",
      order: "viewCount",
      maxResults: String(PAGE),
    },
    key,
    signal
  );
  return itemsOf(page).flatMap(({ id }) =>
    typeof id?.videoId === "string" && isVideoId(id.videoId) ? [id.videoId] : []
  );
};

const byViews = (videos: readonly FoundVideo[]): FoundVideo[] =>
  [...videos].sort((a, b) => (b.views ?? 0) - (a.views ?? 0));

const playlistTitle = async (
  playlistId: string,
  key: string,
  signal?: AbortSignal
): Promise<string> => {
  const page = await api<{ snippet?: { title?: unknown } }>(
    "playlists",
    { part: "snippet", id: playlistId },
    key,
    signal
  );
  return textOf(itemsOf(page)[0]?.snippet?.title) || "Playlist";
};

/**
 * Up to `MAX_FROM_LIST` videos of a playlist or channel. Throws a
 * `LookUpError` with a sentence for the user.
 */
export const lookUpList = async (
  link: ListLink,
  order: ListOrder,
  signal?: AbortSignal
): Promise<FoundList> => {
  const key = await getYoutubeApiKey();
  if (!key) {
    throw new LookUpError(NO_YOUTUBE_KEY, true);
  }
  try {
    if (link.kind === "playlist") {
      const title = await playlistTitle(link.playlistId, key, signal);
      const ids = await idsInPlaylist(
        link.playlistId,
        order === "most-watched" ? MAX_PLAYLIST_VIDEOS : PAGE,
        key,
        signal
      );
      const videos = await usableVideos(ids, key, signal);
      return {
        title,
        videos: (order === "most-watched" ? byViews(videos) : videos).slice(
          0,
          MAX_FROM_LIST
        ),
      };
    }
    const channel = await findChannel(link.channel, key, signal);
    const ids =
      order === "most-watched"
        ? await mostWatchedIds(channel.id, key, signal)
        : await idsInPlaylist(channel.uploads, PAGE, key, signal);
    const videos = await usableVideos(ids, key, signal);
    return {
      title: channel.title,
      videos: order === "most-watched" ? byViews(videos) : videos,
    };
  } catch (error) {
    signal?.throwIfAborted();
    throw lookUpProblem(error);
  }
};
