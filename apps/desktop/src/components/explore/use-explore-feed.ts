import { toast } from "@yusufceng1z/ding-react";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  applyPage,
  type FeedCursor,
  nextRequest,
  startCursor,
} from "@/components/explore/feed-cursor";
import {
  fetchTrendingVideos,
  searchVideos,
  type YoutubeVideo,
} from "@/lib/youtube-api";

/** The Explore tab with the rotating trending feed. */
export const TRENDING_ID = "trending";
/** The Explore tab that shows saved videos instead of a YouTube feed. */
export const SAVED_CATEGORY_ID = "saved";

/** The others have the id of their YouTube category. */
export const CATEGORIES = [
  { id: TRENDING_ID, label: "Trending" },
  { id: SAVED_CATEGORY_ID, label: "Saved" },
  { id: "10", label: "Music" },
  { id: "20", label: "Gaming" },
  { id: "17", label: "Sports" },
  { id: "24", label: "Entertainment" },
  { id: "28", label: "Science & Tech" },
  { id: "1", label: "Film" },
  { id: "25", label: "News" },
  { id: "22", label: "Vlogs" },
  { id: "2", label: "Autos" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];

const PAGE_SIZE = 50;
const NEAR_BOTTOM_PX = 400;

function fetchPage(apiKey: string, cursor: FeedCursor) {
  const request = nextRequest(cursor);
  return request.kind === "search"
    ? searchVideos(apiKey, request.query, PAGE_SIZE, request.pageToken)
    : fetchTrendingVideos(
        apiKey,
        "US",
        PAGE_SIZE,
        request.pageToken,
        request.categoryId
      );
}

interface ExploreFeedOptions {
  apiKey: string;
  category: CategoryId;
  /** False while this feed stands beside the open one: no further pages. */
  open: boolean;
  /** The submitted search, "" for the category itself. */
  query: string;
  scrollRef: RefObject<HTMLDivElement | null>;
}

/**
 * One Explore video feed, from its first page: a category or a search, with
 * endless paging that loads the next page whenever the scroll container gets
 * near its bottom. Another category or search is another feed (a new key).
 */
export function useExploreFeed({
  apiKey,
  category,
  open,
  query,
  scrollRef,
}: ExploreFeedOptions) {
  const [videos, setVideos] = useState<YoutubeVideo[]>([]);
  const [loading, setLoading] = useState<"first" | "more" | null>("first");
  const [error, setError] = useState<string | null>(null);

  const [start] = useState(() =>
    startCursor(query, category === TRENDING_ID ? undefined : category)
  );
  const cursorRef = useRef<FeedCursor>(start);
  const busyRef = useRef(false);
  const goneRef = useRef(false);
  /** The last page did not come: only a scroll or Retry asks again. */
  const failedRef = useRef(false);

  const load = useCallback(
    async (append: boolean) => {
      if (busyRef.current || (append && cursorRef.current.done)) {
        return;
      }
      busyRef.current = true;
      setLoading(append ? "more" : "first");
      if (!append) {
        setError(null);
      }
      try {
        const page = await fetchPage(apiKey, cursorRef.current);
        const next = applyPage(cursorRef.current, page);
        cursorRef.current = next.cursor;
        failedRef.current = false;
        setVideos((prev) => (append ? [...prev, ...next.fresh] : next.fresh));
      } catch (err) {
        failedRef.current = true;
        const message =
          err instanceof Error ? err.message : "Failed to load videos";
        if (!append) {
          setError(message);
          setVideos([]);
        } else if (!goneRef.current) {
          toast.error(message);
        }
      } finally {
        busyRef.current = false;
        setLoading(null);
      }
    },
    [apiKey]
  );

  useEffect(() => {
    goneRef.current = false;
    load(false);
    return () => {
      goneRef.current = true;
    };
  }, [load]);

  // While it is open, each scroll and each finished load asks for the next
  // page when the videos end near the bottom of the view.
  useEffect(() => {
    const el = scrollRef.current;
    if (!(open && el)) {
      return;
    }
    const loadMoreIfNearBottom = () => {
      if (el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX) {
        load(true);
      }
    };
    if (loading === null && !failedRef.current) {
      loadMoreIfNearBottom();
    }
    el.addEventListener("scroll", loadMoreIfNearBottom, { passive: true });
    return () => el.removeEventListener("scroll", loadMoreIfNearBottom);
  }, [open, loading, load, scrollRef]);

  return {
    videos,
    isLoading: loading === "first",
    isLoadingMore: loading === "more",
    error,
    retry: () => load(false),
  };
}
