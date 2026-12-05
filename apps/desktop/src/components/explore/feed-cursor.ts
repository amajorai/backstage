import {
  type PagedVideos,
  TRENDING_CATEGORIES,
  type YoutubeVideo,
} from "@/lib/youtube-api";

/** Where the Explore feed is between page loads. */
export interface FeedCursor {
  /** The submitted search; "" shows the category feed. */
  query: string;
  /** The chosen category; undefined runs the rotating trending feed. */
  categoryId: string | undefined;
  pageToken?: string;
  /** Position in TRENDING_CATEGORIES while the rotating feed runs. */
  trendingIndex: number;
  /** Ids already shown, so a page never repeats a video. */
  seen: ReadonlySet<string>;
  /**
   * New videos the rotating feed has shown in its current round of trending
   * categories. A whole round without one means every video it can offer has
   * been seen.
   */
  roundFresh: number;
  /**
   * True once paging can add nothing: a search has no further page, or the
   * rotating feed went through every trending category without a new video.
   * Paging stops until the feed starts over.
   */
  done: boolean;
}

/** The next page to ask YouTube for. */
export type FeedRequest =
  | { kind: "search"; query: string; pageToken?: string }
  | { kind: "trending"; categoryId: string | undefined; pageToken?: string };

/** A cursor at the first page of a search or category feed. */
export function startCursor(
  query: string,
  categoryId: string | undefined
): FeedCursor {
  return {
    query,
    categoryId,
    trendingIndex: 0,
    seen: new Set(),
    roundFresh: 0,
    done: false,
  };
}

export function nextRequest(cursor: FeedCursor): FeedRequest {
  const { query, categoryId, trendingIndex, pageToken } = cursor;
  if (query) {
    return { kind: "search", query, pageToken };
  }
  return {
    kind: "trending",
    categoryId: categoryId ?? TRENDING_CATEGORIES[trendingIndex],
    pageToken,
  };
}

/**
 * The cursor after a page arrived, and the videos of that page not shown
 * before. When a category runs out of pages it starts over from the top
 * (and may show its videos again); the rotating feed moves on to the next
 * trending category instead, and is done after a whole round of categories
 * that brought no new video.
 */
export function applyPage(
  cursor: FeedCursor,
  page: PagedVideos
): { cursor: FeedCursor; fresh: YoutubeVideo[] } {
  const lastPage = !page.nextPageToken;
  const rotating = !cursor.query && cursor.categoryId === undefined;
  let { seen, trendingIndex } = cursor;
  if (lastPage && !cursor.query && !rotating) {
    seen = new Set();
  }
  const fresh = page.videos.filter((v) => !seen.has(v.id));
  let roundFresh = rotating ? cursor.roundFresh + fresh.length : 0;
  let done = Boolean(cursor.query) && lastPage;
  if (rotating && lastPage) {
    trendingIndex = (trendingIndex + 1) % TRENDING_CATEGORIES.length;
    if (trendingIndex === 0) {
      done = roundFresh === 0;
      roundFresh = 0;
    }
  }
  return {
    cursor: {
      ...cursor,
      pageToken: page.nextPageToken,
      trendingIndex,
      seen: new Set([...seen, ...fresh.map((v) => v.id)]),
      roundFresh,
      done,
    },
    fresh,
  };
}
