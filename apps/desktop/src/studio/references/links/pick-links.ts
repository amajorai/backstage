// Which of the found videos are added: the ticked ones, and of a playlist or
// channel the number the user asked for. Each video once. Pure.

import {
  type FoundList,
  type FoundVideo,
  type ListLink,
  type ListOrder,
  MAX_FROM_LIST,
} from "@/studio/references/links/look-up-links";
import {
  linkKey,
  type PastedLink,
  youtubeUrl,
} from "@/studio/references/links/parse-links";
import type { NewLink } from "@/studio/references/reference-actions";
import type { VideoReference } from "@/studio/references/types";

export type ListMode = ListOrder | "by-hand";

export interface ListChoice {
  mode: ListMode;
  /** How many from the top; not used when picked by hand. */
  count: number;
  picked: readonly string[];
}

export const DEFAULT_LIST_COUNT = 10;

/** The number in the field, inside what one list can give. */
export const listCount = (value: number): number =>
  Number.isFinite(value)
    ? Math.min(MAX_FROM_LIST, Math.max(1, Math.round(value)))
    : DEFAULT_LIST_COUNT;

/** Picking by hand shows the list in its own order. */
export const orderOf = (mode: ListMode): ListOrder =>
  mode === "most-watched" ? "most-watched" : "newest";

/** A list is asked for again for another order. */
export const listRequestKey = (link: ListLink, mode: ListMode): string =>
  `${link.key}|${orderOf(mode)}`;

export const isListLink = (link: PastedLink): link is ListLink =>
  link.kind === "playlist" || link.kind === "channel";

/** The videos a choice takes from a list. */
export const videosOfChoice = (
  { videos }: FoundList,
  { mode, count, picked }: ListChoice
): FoundVideo[] =>
  mode === "by-hand"
    ? videos.filter(({ videoId }) => picked.includes(videoId))
    : videos.slice(0, count);

/** Keys of the links a collection has already. */
export const keysOf = (
  references: readonly VideoReference[]
): ReadonlySet<string> =>
  new Set(
    references.flatMap(({ source }) =>
      source.type === "link" ? [linkKey(source)] : []
    )
  );

const newVideo = ({
  videoId,
  title,
  durationMs,
  hidden,
  note,
}: FoundVideo): NewLink => ({
  link: { type: "link", url: youtubeUrl(videoId), videoId },
  title,
  ...(durationMs ? { durationMs } : {}),
  ...(hidden && note ? { problem: note } : {}),
});

interface Findings {
  /** Undefined while it is looked up. */
  videoOf: (videoId: string) => FoundVideo | undefined;
  listOf: (link: ListLink) => FoundList | undefined;
  choiceOf: (link: ListLink) => ListChoice;
}

/** What one pasted link gives: nothing while it is looked up. */
const videosOf = (
  link: PastedLink,
  { videoOf, listOf, choiceOf }: Findings
): NewLink[] => {
  if (isListLink(link)) {
    const list = listOf(link);
    return list ? videosOfChoice(list, choiceOf(link)).map(newVideo) : [];
  }
  if (link.kind === "other") {
    return [{ link: { type: "link", url: link.url }, title: link.title }];
  }
  const video = videoOf(link.videoId);
  return video && !video.problem ? [newVideo(video)] : [];
};

/** Everything to add, in the order of the pasted text. */
export const linksToAdd = ({
  links,
  unticked,
  present,
  ...findings
}: Findings & {
  links: readonly PastedLink[];
  /** Single links only; a list has its own choice. */
  unticked: ReadonlySet<string>;
  present: ReadonlySet<string>;
}): NewLink[] => {
  const chosen = new Map<string, NewLink>();
  for (const link of links) {
    const isLeftOut = !isListLink(link) && unticked.has(link.key);
    for (const entry of isLeftOut ? [] : videosOf(link, findings)) {
      const key = linkKey(entry.link);
      if (!(present.has(key) || chosen.has(key))) {
        chosen.set(key, entry);
      }
    }
  }
  return [...chosen.values()];
};
