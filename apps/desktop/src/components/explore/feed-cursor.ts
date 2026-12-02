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
   * True once a search has no further page. Asking again would only fetch
   * its first page, which adds nothing, so paging stops until the feed
   * starts over.
   */
  searchDone: boolean;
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
    searchDone: false,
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
 * trending category instead.
 */
export function applyPage(
  cursor: FeedCursor,
  page: PagedVideos
): { cursor: FeedCursor; fresh: YoutubeVideo[] } {
  let { seen, trendingIndex } = cursor;
  if (!(cursor.query || page.nextPageToken)) {
    if (cursor.categoryId === undefined) {
      trendingIndex = (trendingIndex + 1) % TRENDING_CATEGORIES.length;
    } else {
      seen = new Set();
    }
  }
  const fresh = page.videos.filter((v) => !seen.has(v.id));
  return {
    cursor: {
      ...cursor,
      pageToken: page.nextPageToken,
      trendingIndex,
      seen: new Set([...seen, ...fresh.map((v) => v.id)]),
      searchDone: Boolean(cursor.query) && !page.nextPageToken,
    },
    fresh,
  };
}
