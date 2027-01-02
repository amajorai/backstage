import { describe, expect, test } from "bun:test";
import {
  VIDEO_A,
  VIDEO_B,
  waitingLink,
} from "@/studio/references/__tests__/samples";
import type { FoundList } from "@/studio/references/links/look-up-links";
import { findLinks } from "@/studio/references/links/parse-links";
import {
  DEFAULT_LIST_COUNT,
  keysOf,
  type ListChoice,
  linksToAdd,
  listCount,
  listRequestKey,
} from "@/studio/references/links/pick-links";

const VIDEO_C = "cccccccccc3";
const LIST: FoundList = {
  title: "Favourites",
  videos: [VIDEO_A, VIDEO_B, VIDEO_C].map((videoId) => ({
    videoId,
    title: videoId,
    durationMs: 1000,
  })),
};
const PLAYLIST = "https://www.youtube.com/playlist?list=PL12345";

const add = (
  text: string,
  {
    choice = { mode: "newest", count: 2, picked: [] },
    unticked = [],
    present = [],
  }: {
    choice?: ListChoice;
    unticked?: string[];
    present?: string[];
  } = {}
): string[] =>
  linksToAdd({
    links: findLinks(text),
    videoOf: (videoId) =>
      videoId === VIDEO_C
        ? { videoId, title: videoId, problem: "It is gone." }
        : { videoId, title: videoId },
    listOf: () => LIST,
    choiceOf: () => choice,
    unticked: new Set(unticked),
    present: new Set(present),
  }).map(({ link }) => link.videoId ?? link.url);

describe("which links are added", () => {
  test("the ticked ones that exist, each once", () => {
    const text = [
      `https://youtu.be/${VIDEO_A}`,
      `https://youtu.be/${VIDEO_B}`,
      `https://youtu.be/${VIDEO_C}`,
      "https://vimeo.com/1",
      PLAYLIST,
    ].join("\n");
    expect(add(text)).toEqual([VIDEO_A, VIDEO_B, "https://vimeo.com/1"]);
    expect(add(text, { unticked: [`video:${VIDEO_B}`] })).toEqual([
      VIDEO_A,
      "https://vimeo.com/1",
      VIDEO_B,
    ]);
  });

  test("of a list the first ones, or the ones picked by hand", () => {
    expect(add(PLAYLIST)).toEqual([VIDEO_A, VIDEO_B]);
    expect(
      add(PLAYLIST, {
        choice: { mode: "by-hand", count: 1, picked: [VIDEO_C, VIDEO_A] },
      })
    ).toEqual([VIDEO_A, VIDEO_C]);
  });

  test("an unlisted video with the reason why Gemini does not get it", () => {
    const [added] = linksToAdd({
      links: findLinks(`https://youtu.be/${VIDEO_A}`),
      videoOf: (videoId) => ({
        videoId,
        title: "A",
        hidden: true,
        note: "Unlisted.",
      }),
      listOf: () => undefined,
      choiceOf: () => ({ mode: "newest", count: 1, picked: [] }),
      unticked: new Set(),
      present: new Set(),
    });
    expect(added.problem).toBe("Unlisted.");
  });

  test("nothing that is in the collection already", () => {
    const present = [
      ...keysOf([waitingLink("a", VIDEO_A), waitingLink("b", VIDEO_B)]),
    ];
    expect(add(`https://youtu.be/${VIDEO_A} ${PLAYLIST}`, { present })).toEqual(
      []
    );
  });
});

describe("the choice for a list", () => {
  test("keeps the number inside what a list can give", () => {
    expect([0, 3.4, 999, Number.NaN].map(listCount)).toEqual([
      1,
      3,
      50,
      DEFAULT_LIST_COUNT,
    ]);
  });

  test("picking by hand needs no new lookup after the newest", () => {
    const [link] = findLinks(PLAYLIST);
    if (link.kind !== "playlist") {
      throw new Error("not a playlist");
    }
    expect(listRequestKey(link, "by-hand")).toBe(
      listRequestKey(link, "newest")
    );
    expect(listRequestKey(link, "most-watched")).not.toBe(
      listRequestKey(link, "newest")
    );
  });
});
