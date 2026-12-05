import { describe, expect, test } from "bun:test";
import {
  applyPage,
  type FeedCursor,
  nextRequest,
  startCursor,
} from "@/components/explore/feed-cursor";
import { TRENDING_CATEGORIES, type YoutubeVideo } from "@/lib/youtube-api";

const video = (id: string): YoutubeVideo => ({
  id,
  title: `Video ${id}`,
  channelTitle: "Channel",
  thumbnailUrl: `https://img/${id}.jpg`,
  viewCount: 0,
  likeCount: 0,
  commentCount: 0,
  publishedAt: "2026-12-01T00:00:00Z",
  durationSeconds: 60,
});

const ids = (videos: YoutubeVideo[]) => videos.map((v) => v.id);

describe("nextRequest", () => {
  test("a query searches, with the page token", () => {
    const cursor = { ...startCursor("cats", "10"), pageToken: "p2" };
    expect(nextRequest(cursor)).toEqual({
      kind: "search",
      query: "cats",
      pageToken: "p2",
    });
  });

  test("a chosen category asks for that category", () => {
    expect(nextRequest(startCursor("", "20"))).toEqual({
      kind: "trending",
      categoryId: "20",
      pageToken: undefined,
    });
  });

  test("the rotating feed asks for the current trending category", () => {
    const cursor = { ...startCursor("", undefined), trendingIndex: 2 };
    expect(nextRequest(cursor)).toEqual({
      kind: "trending",
      categoryId: TRENDING_CATEGORIES[2],
      pageToken: undefined,
    });
  });
});

describe("applyPage", () => {
  test("keeps only unseen videos and stores the next page token", () => {
    const first = applyPage(startCursor("q", undefined), {
      videos: [video("a"), video("b")],
      nextPageToken: "p2",
    });
    expect(ids(first.fresh)).toEqual(["a", "b"]);
    expect(first.cursor.pageToken).toBe("p2");

    const second = applyPage(first.cursor, {
      videos: [video("b"), video("c")],
      nextPageToken: "p3",
    });
    expect(ids(second.fresh)).toEqual(["c"]);
    expect([...second.cursor.seen].sort()).toEqual(["a", "b", "c"]);
  });

  test("the rotating feed moves to the next category and wraps around", () => {
    const last = TRENDING_CATEGORIES.length - 1;
    const atEnd = { ...startCursor("", undefined), trendingIndex: last };
    const { cursor } = applyPage(atEnd, { videos: [video("a")] });
    expect(cursor.trendingIndex).toBe(0);
    expect(cursor.pageToken).toBeUndefined();
    expect(
      applyPage(startCursor("", undefined), { videos: [] }).cursor.trendingIndex
    ).toBe(1);
  });

  test("a chosen category that runs out starts over and may repeat videos", () => {
    const seenA = applyPage(startCursor("", "10"), {
      videos: [video("a")],
      nextPageToken: "p2",
    }).cursor;
    const { cursor, fresh } = applyPage(seenA, { videos: [video("a")] });
    expect(ids(fresh)).toEqual(["a"]);
    expect(cursor.trendingIndex).toBe(0);
    expect(cursor.pageToken).toBeUndefined();
  });

  test("a search that runs out changes neither the category nor the seen list", () => {
    const seenA = applyPage(startCursor("q", undefined), {
      videos: [video("a")],
      nextPageToken: "p2",
    }).cursor;
    const { cursor, fresh } = applyPage(seenA, { videos: [video("a")] });
    expect(fresh).toEqual([]);
    expect(cursor.trendingIndex).toBe(0);
  });

  test("regression: a search without a further page is marked done, so paging stops instead of fetching its first page again and again", () => {
    expect(startCursor("q", undefined).done).toBe(false);
    const short = applyPage(startCursor("rare words", undefined), {
      videos: [video("a")],
    });
    expect(short.cursor.done).toBe(true);
    const long = applyPage(startCursor("cats", undefined), {
      videos: [video("a")],
      nextPageToken: "p2",
    });
    expect(long.cursor.done).toBe(false);
    expect(applyPage(long.cursor, { videos: [video("b")] }).cursor.done).toBe(
      true
    );
  });

  test("a chosen category never counts as done: it starts over", () => {
    let cursor = startCursor("", "10");
    for (let round = 0; round < 3; round++) {
      cursor = applyPage(cursor, { videos: [video("a")] }).cursor;
      expect(cursor.done).toBe(false);
    }
  });

  /** One last page of each trending category, in order. */
  const round = (start: FeedCursor, videosOf: (i: number) => string[]) => {
    let cursor = start;
    const shown: string[] = [];
    for (let i = 0; i < TRENDING_CATEGORIES.length; i++) {
      if (cursor.done) {
        throw new Error(`the feed stopped before category ${i} of the round`);
      }
      const next = applyPage(cursor, { videos: videosOf(i).map(video) });
      shown.push(...ids(next.fresh));
      cursor = next.cursor;
    }
    return { cursor, shown };
  };

  test("regression: the rotating trending feed stops paging once a whole round of categories brings no new video", () => {
    const first = round(startCursor("", undefined), (i) => [`v${i}`]);
    expect(first.shown).toHaveLength(TRENDING_CATEGORIES.length);
    expect(first.cursor.done).toBe(false);
    expect(first.cursor.trendingIndex).toBe(0);

    const second = round(first.cursor, (i) => [`v${i}`]);
    expect(second.shown).toEqual([]);
    expect(second.cursor.done).toBe(true);
  });

  test("one new video in a round keeps the rotating feed going", () => {
    const first = round(startCursor("", undefined), (i) => [`v${i}`]);
    const last = TRENDING_CATEGORIES.length - 1;
    const second = round(first.cursor, (i) =>
      i === last ? ["v0", "new"] : [`v${i}`]
    );
    expect(second.shown).toEqual(["new"]);
    expect(second.cursor.done).toBe(false);
    expect(round(second.cursor, (i) => [`v${i}`]).cursor.done).toBe(true);
  });

  test("pages inside a trending category count toward its round", () => {
    const paged = applyPage(startCursor("", undefined), {
      videos: [video("a")],
      nextPageToken: "p2",
    }).cursor;
    expect(paged.roundFresh).toBe(1);
    expect(paged.trendingIndex).toBe(0);
    const { cursor } = round(paged, (i) => (i === 0 ? ["a"] : []));
    // The round that started with the paged category brought "a".
    expect(cursor.done).toBe(false);
  });

  test("a first round of empty categories stops the rotating feed", () => {
    let cursor = startCursor("", undefined);
    for (const _category of TRENDING_CATEGORIES) {
      cursor = applyPage(cursor, { videos: [] }).cursor;
    }
    expect(cursor.done).toBe(true);
  });

  test("does not change the cursor it was given", () => {
    const start = startCursor("", undefined);
    applyPage(start, { videos: [video("a")] });
    expect(start.seen.size).toBe(0);
    expect(start.trendingIndex).toBe(0);
  });
});
