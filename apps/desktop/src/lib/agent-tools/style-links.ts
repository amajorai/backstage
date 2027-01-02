// Links for `backstage_add_reference_videos`: looks them up the way the "Add
// links" window does, and says what an added link still waits for. A tool can
// add links and read whether the user agreed to Gemini; it has no way to agree.

import {
  type FoundList,
  type FoundVideo,
  type ListOrder,
  lookUpList,
  lookUpVideos,
} from "@/studio/references/links/look-up-links";
import { findLinks } from "@/studio/references/links/parse-links";
import {
  DEFAULT_LIST_COUNT,
  isListLink,
  linksToAdd,
  listCount,
} from "@/studio/references/links/pick-links";
import { mayWatchLinks } from "@/studio/references/links/watch-consent";
import type { WaitReason } from "@/studio/references/links/watch-video";
import { useReadingStore } from "@/studio/references/reading-store";
import { type NewLink, needsFile } from "@/studio/references/reference-actions";
import type { VideoReference } from "@/studio/references/types";
import { errorMessage, num, str, strList, type ToolArgs } from "./types";

/** Shorter than the time the tool has (`style.json`). */
const LOOKUP_TIMEOUT_MS = 90_000;
const TOO_SLOW = "YouTube did not answer in time.";

const WAITS_FOR: Record<WaitReason, string> = {
  choice:
    "The user has to agree on the Styles page that Gemini watches YouTube links. Only the user can do that.",
  key: "The user has to set up or check the Gemini key in Settings.",
  minute: "Google's limit for the user's Gemini key. It goes on by itself.",
  day: "Google's limit for the user's Gemini key. It goes on by itself.",
  offline: "An internet connection.",
  busy: "Google could not answer. It goes on by itself.",
};

const NEEDS_FILE =
  "Only YouTube links can be watched. The user has to add the file of this video on the Styles page.";

/** What a link waits for, or undefined when it waits for nothing. */
export const linkWaitsFor = (reference: VideoReference): string | undefined => {
  if (reference.source.type !== "link") {
    return;
  }
  if (needsFile(reference)) {
    return NEEDS_FILE;
  }
  if (reference.status !== "waiting") {
    return;
  }
  if (!mayWatchLinks()) {
    return WAITS_FOR.choice;
  }
  const pause = useReadingStore.getState().linksPaused;
  return pause ? WAITS_FOR[pause.reason] : undefined;
};

export interface LinksFromArgs {
  links: NewLink[];
  /** One sentence for each link that cannot be added. */
  problems: string[];
}

const findAll = async (
  args: ToolArgs,
  signal: AbortSignal
): Promise<LinksFromArgs> => {
  const given = strList(args, "links") ?? [];
  const problems = given.flatMap((text) =>
    findLinks(text).length === 0 ? [`${text} is not a web link.`] : []
  );
  const links = findLinks(given.join("\n"));
  const order: ListOrder =
    str(args, "order") === "most-watched" ? "most-watched" : "newest";
  const count = listCount(num(args, "perList") ?? DEFAULT_LIST_COUNT);

  const ids = links.flatMap((link) =>
    link.kind === "video" ? [link.videoId] : []
  );
  const videos = new Map<string, FoundVideo>();
  for (const video of (await lookUpVideos(ids, signal)).videos) {
    videos.set(video.videoId, video);
    if (video.problem) {
      problems.push(`${video.title}: ${video.problem}`);
    }
  }
  const lists = new Map<string, FoundList>();
  for (const link of links.filter(isListLink)) {
    try {
      const list = await lookUpList(link, order, signal);
      lists.set(link.key, list);
      if (list.videos.length === 0) {
        problems.push(`${link.url}: It has no public videos.`);
      }
    } catch (error) {
      // A broken link only costs itself.
      problems.push(
        `${link.url}: ${signal.aborted ? TOO_SLOW : errorMessage(error)}`
      );
    }
  }
  return {
    links: linksToAdd({
      links,
      videoOf: (videoId) => videos.get(videoId),
      listOf: ({ key }) => lists.get(key),
      choiceOf: () => ({ mode: order, count, picked: [] }),
      unticked: new Set(),
      present: new Set(),
    }),
    problems,
  };
};

/** The videos behind `links`, with `order` and `perList` for the lists. */
export const linksFromArgs = async (args: ToolArgs): Promise<LinksFromArgs> => {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), LOOKUP_TIMEOUT_MS);
  try {
    return await findAll(args, abort.signal);
  } catch (error) {
    if (abort.signal.aborted) {
      throw new Error(TOO_SLOW);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
};
