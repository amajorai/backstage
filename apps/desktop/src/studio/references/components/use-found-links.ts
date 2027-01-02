// What is known about the pasted links: finds them in the text, looks each
// one up once, and keeps what the user chose. Typing on gives up lookups that
// are not done and starts them again.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  readListChoice,
  saveListChoice,
} from "@/studio/references/components/view-state";
import {
  type FoundList,
  type FoundVideo,
  type FoundVideos,
  type ListLink,
  LookUpError,
  lookUpList,
  lookUpVideos,
} from "@/studio/references/links/look-up-links";
import { findLinks } from "@/studio/references/links/parse-links";
import {
  isListLink,
  type ListChoice,
  linksToAdd,
  listRequestKey,
} from "@/studio/references/links/pick-links";

const TYPING_PAUSE_MS = 300;
const LOOKUP_TIMEOUT_MS = 30_000;
const SEPARATOR = "\n";

const TOO_SLOW = "YouTube did not answer in time.";

/** A list that was looked up, or why it could not be. */
export type ListResult =
  | { list: FoundList; error?: undefined }
  | { list?: undefined; error: LookUpError };

/** The text once typing rests. */
const useRested = (text: string): string => {
  const [rested, setRested] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setRested(text), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return rested;
};

/** One lookup: given up by the page, or by itself when it takes too long. */
const startLookup = () => {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), LOOKUP_TIMEOUT_MS);
  let left = false;
  return {
    signal: abort.signal,
    /** The page asks for something else by now. */
    isLeft: () => left,
    leave: () => {
      left = true;
      clearTimeout(timer);
      abort.abort();
    },
  };
};

const useVideos = (idsKey: string) => {
  const known = useRef(new Map<string, FoundVideo>());
  const [answer, setAnswer] = useState<
    Omit<FoundVideos, "videos"> & { videos: ReadonlyMap<string, FoundVideo> }
  >({ videos: known.current, hasKey: true, notice: null });

  useEffect(() => {
    const missing = idsKey
      .split(SEPARATOR)
      .filter((id) => id && !known.current.has(id));
    if (missing.length === 0) {
      return;
    }
    const lookup = startLookup();
    lookUpVideos(missing, lookup.signal)
      .catch(
        // Even the title is not needed to add a video.
        (): FoundVideos => ({
          videos: missing.map((videoId) => ({
            videoId,
            title: `YouTube video ${videoId}`,
            note: TOO_SLOW,
          })),
          hasKey: true,
          notice: null,
        })
      )
      .then(({ videos, hasKey, notice }) => {
        if (lookup.isLeft()) {
          return;
        }
        for (const video of videos) {
          known.current.set(video.videoId, video);
        }
        setAnswer({ videos: new Map(known.current), hasKey, notice });
      });
    return lookup.leave;
  }, [idsKey]);

  return answer;
};

const useLists = (links: readonly ListLink[], requestsKey: string) => {
  const latest = useRef(links);
  latest.current = links;
  const known = useRef(new Map<string, ListResult>());
  const [results, setResults] = useState<ReadonlyMap<string, ListResult>>(
    known.current
  );
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` asks again for a list that failed
  useEffect(() => {
    const lookup = startLookup();
    for (const request of requestsKey.split(SEPARATOR).filter(Boolean)) {
      const order = request.endsWith("most-watched")
        ? "most-watched"
        : "newest";
      const link = latest.current.find(
        (entry) => listRequestKey(entry, order) === request
      );
      if (!link || known.current.has(request)) {
        continue;
      }
      lookUpList(link, order, lookup.signal)
        .then((list): ListResult => ({ list }))
        .catch(
          (error): ListResult => ({
            error:
              error instanceof LookUpError ? error : new LookUpError(TOO_SLOW),
          })
        )
        .then((result) => {
          if (!lookup.isLeft()) {
            known.current.set(request, result);
            setResults(new Map(known.current));
          }
        });
    }
    return lookup.leave;
  }, [requestsKey, attempt]);

  const retry = (request: string): void => {
    known.current.delete(request);
    setResults(new Map(known.current));
    setAttempt((count) => count + 1);
  };

  return { results, retry };
};

/** `present` has the keys of the links that are in the collection already. */
export const useFoundLinks = (text: string, present: ReadonlySet<string>) => {
  const rested = useRested(text);
  const links = useMemo(() => findLinks(rested), [rested]);
  const lists = useMemo(() => links.filter(isListLink), [links]);
  const [choices, setChoices] = useState<ReadonlyMap<string, ListChoice>>(
    new Map()
  );
  const [fallback] = useState(readListChoice);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());

  const choiceOf = (link: ListLink): ListChoice =>
    choices.get(link.key) ?? { ...fallback, picked: [] };
  const requestOf = (link: ListLink): string =>
    listRequestKey(link, choiceOf(link).mode);

  const videoIds = links.flatMap((link) =>
    link.kind === "video" ? [link.videoId] : []
  );
  const { videos, hasKey, notice } = useVideos(videoIds.join(SEPARATOR));
  const { results, retry } = useLists(
    lists,
    lists.map(requestOf).join(SEPARATOR)
  );

  return {
    links,
    hasKey,
    notice,
    unticked,
    choiceOf,
    videoOf: (videoId: string) => videos.get(videoId),
    resultOf: (link: ListLink) => results.get(requestOf(link)),
    retry: (link: ListLink) => retry(requestOf(link)),
    /** Something is not known yet, or the text just changed. */
    busy:
      rested !== text ||
      videoIds.some((id) => !videos.has(id)) ||
      lists.some((link) => !results.has(requestOf(link))),
    chosen: linksToAdd({
      links,
      present,
      unticked,
      choiceOf,
      videoOf: (videoId) => videos.get(videoId),
      listOf: (link) => results.get(requestOf(link))?.list,
    }),
    tick: (key: string, ticked: boolean) => {
      const next = new Set(unticked);
      if (ticked) {
        next.delete(key);
      } else {
        next.add(key);
      }
      setUnticked(next);
    },
    choose: (link: ListLink, choice: ListChoice) => {
      setChoices(new Map(choices).set(link.key, choice));
      saveListChoice(choice.mode, choice.count);
    },
  };
};

export type FoundLinks = ReturnType<typeof useFoundLinks>;
