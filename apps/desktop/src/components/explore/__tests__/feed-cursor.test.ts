import { describe, expect, test } from "bun:test";
import {
  applyPage,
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
    expect(startCursor("q", undefined).searchDone).toBe(false);
    const short = applyPage(startCursor("rare words", undefined), {
      videos: [video("a")],
    });
    expect(short.cursor.searchDone).toBe(true);
    const long = applyPage(startCursor("cats", undefined), {
      videos: [video("a")],
      nextPageToken: "p2",
    });
    expect(long.cursor.searchDone).toBe(false);
    expect(
      applyPage(long.cursor, { videos: [video("b")] }).cursor.searchDone
    ).toBe(true);
  });

  test("category feeds never count as done: they start over or rotate", () => {
    expect(
      applyPage(startCursor("", "10"), { videos: [video("a")] }).cursor
        .searchDone
    ).toBe(false);
    expect(
      applyPage(startCursor("", undefined), { videos: [video("a")] }).cursor
        .searchDone
    ).toBe(false);
  });

  test.todo(
    "the rotating trending feed stops paging once a whole round of categories brings no new video (today it keeps asking YouTube while the view stays near the bottom; the stop rule, such as how many empty pages make a round, is a product choice)",
    () => {
      let cursor = startCursor("", undefined);
      for (let i = 0; i < TRENDING_CATEGORIES.length; i++) {
        cursor = applyPage(cursor, { videos: [] }).cursor;
      }
      expect(cursor.searchDone).toBe(true);
    }
  );

  test("does not change the cursor it was given", () => {
    const start = startCursor("", undefined);
    applyPage(start, { videos: [video("a")] });
    expect(start.seen.size).toBe(0);
    expect(start.trendingIndex).toBe(0);
  });
});
