// Finds links in pasted text, one per line or between other words, and tells
// what each one is: a YouTube video, a playlist, a channel, or a page of
// another site. Pure: nothing is looked up here.

import type { LinkSource } from "@/studio/references/types";

/** How a YouTube link names a channel. */
export interface ChannelName {
  by: "id" | "handle" | "username" | "custom";
  value: string;
}

export type PastedLink =
  | { kind: "video"; key: string; url: string; videoId: string }
  | { kind: "playlist"; key: string; url: string; playlistId: string }
  | { kind: "channel"; key: string; url: string; channel: ChannelName }
  | { kind: "other"; key: string; url: string; title: string };

/** More than this in one paste is surely not a list of favourites. */
export const MAX_PASTED_LINKS = 200;
const MAX_URL_LENGTH = 2048;

const LINK_IN_TEXT =
  /(?:https?:\/\/|\b(?:(?:www|m|music)\.)?(?:youtube\.com|youtu\.be)\/)[^\s<>"'`\\]+/gi;
/** Two links with only a comma between them. */
const GLUED_LINKS = /[,;|](?=https?:\/\/)/gi;
/** Ends of a sentence or a bracket; a video id can end in _ or -. */
const TRAILING_MARKS = /[.,;:!?*\])}]+$/;
const TRAILING_SLASHES = /\/+$/;
const HAS_SCHEME = /^https?:\/\//i;
const WWW = /^www\./;

const VIDEO_ID = /^[\w-]{11}$/;
const PLAYLIST_ID = /^[\w-]{2,80}$/;
const CHANNEL_ID = /^UC[\w-]{22}$/;
/** Handles may hold letters of any alphabet. */
const CHANNEL_NAME = /^[\p{L}\p{M}\p{N}._·-]{1,100}$/u;

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
]);
const SHORT_HOST = "youtu.be";
/** `youtube.com/<word>/<video id>` */
const VIDEO_FOLDERS = new Set(["shorts", "live", "embed", "v", "e"]);

/** The one address of a video, the form Gemini and YouTube both take. */
export const youtubeUrl = (videoId: string): string =>
  `https://www.youtube.com/watch?v=${videoId}`;

/** The picture YouTube keeps for every video. */
export const youtubePicture = (videoId: string): string =>
  `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;

export const isVideoId = (value: string): boolean => VIDEO_ID.test(value);

const parseUrl = (raw: string): URL | null => {
  if (raw.length > MAX_URL_LENGTH) {
    return null;
  }
  try {
    const url = new URL(HAS_SCHEME.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return null;
    }
    // A name or password in a link has no place in a saved list.
    url.username = "";
    url.password = "";
    url.hash = "";
    return url;
  } catch {
    return null;
  }
};

const decoded = (part: string): string => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

const videoLink = (videoId: string | null): PastedLink | null =>
  videoId && isVideoId(videoId)
    ? {
        kind: "video",
        key: `video:${videoId}`,
        url: youtubeUrl(videoId),
        videoId,
      }
    : null;

const playlistLink = (playlistId: string | null): PastedLink | null =>
  playlistId && PLAYLIST_ID.test(playlistId)
    ? {
        kind: "playlist",
        key: `playlist:${playlistId}`,
        url: `https://www.youtube.com/playlist?list=${playlistId}`,
        playlistId,
      }
    : null;

const channelNameOf = (parts: readonly string[]): ChannelName | null => {
  const [first = "", second = ""] = parts;
  if (first.startsWith("@")) {
    return { by: "handle", value: first.slice(1) };
  }
  switch (first) {
    case "channel":
      return CHANNEL_ID.test(second) ? { by: "id", value: second } : null;
    case "user":
      return { by: "username", value: second };
    case "c":
      return { by: "custom", value: second };
    default:
      return null;
  }
};

const channelLink = (url: URL, parts: readonly string[]): PastedLink | null => {
  const channel = channelNameOf(parts);
  return channel && CHANNEL_NAME.test(channel.value)
    ? {
        kind: "channel",
        // Ids tell capitals apart, names do not.
        key: `channel:${channel.by}:${
          channel.by === "id" ? channel.value : channel.value.toLowerCase()
        }`,
        url: url.href,
        channel,
      }
    : null;
};

const youtubeLink = (url: URL, host: string): PastedLink | null => {
  const parts = url.pathname.split("/").filter(Boolean).map(decoded);
  if (host === SHORT_HOST) {
    return videoLink(parts[0] ?? null);
  }
  const [first = "", second = ""] = parts;
  // A video opened from a playlist names both: the video is what was meant.
  return (
    videoLink(url.searchParams.get("v")) ??
    (VIDEO_FOLDERS.has(first) ? videoLink(second) : null) ??
    (first === "playlist" || first === "watch" || second === "videoseries"
      ? playlistLink(url.searchParams.get("list"))
      : null) ??
    channelLink(url, parts)
  );
};

/** "vimeo.com/12345": what stands for a page nothing is known about. */
const otherTitle = (url: URL): string => {
  const path = decoded(url.pathname).replace(TRAILING_SLASHES, "");
  return `${url.hostname.replace(WWW, "")}${path}`.slice(0, 200);
};

const linkOf = (raw: string): PastedLink | null => {
  const url = parseUrl(raw);
  if (!url) {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(WWW, "");
  const known =
    host === SHORT_HOST || YOUTUBE_HOSTS.has(host)
      ? youtubeLink(url, host)
      : null;
  return (
    known ?? {
      kind: "other",
      key: `other:${url.href}`,
      url: url.href,
      title: otherTitle(url),
    }
  );
};

/** Every link in the text once, in the order of the text. */
export const findLinks = (text: string): PastedLink[] => {
  const links = new Map<string, PastedLink>();
  for (const [raw] of text.replace(GLUED_LINKS, " ").matchAll(LINK_IN_TEXT)) {
    const link = linkOf(raw.replace(TRAILING_MARKS, ""));
    if (link && !links.has(link.key)) {
      links.set(link.key, link);
      if (links.size === MAX_PASTED_LINKS) {
        break;
      }
    }
  }
  return [...links.values()];
};

/**
 * The link of one video as it is saved, or null for a list, a channel or
 * something that is no web address.
 */
export const cleanLink = (raw: string): LinkSource | null => {
  const link = linkOf(raw.trim());
  if (link?.kind === "video") {
    return { type: "link", url: link.url, videoId: link.videoId };
  }
  return link?.kind === "other" && HAS_SCHEME.test(raw.trim())
    ? { type: "link", url: link.url }
    : null;
};

/** The same video gives the same key, however its link was written. */
export const linkKey = ({ url, videoId }: LinkSource): string =>
  videoId ? `video:${videoId}` : `other:${url}`;
