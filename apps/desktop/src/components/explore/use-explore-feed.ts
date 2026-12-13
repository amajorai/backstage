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
import { getYoutubeApiKey } from "@/lib/youtube-store";

/** The Explore tab that shows saved videos instead of a YouTube feed. */
export const SAVED_CATEGORY_ID = "saved";

export const CATEGORIES = [
  { id: undefined, label: "Trending" },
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

/**
 * The Explore video feed: the YouTube API key, the chosen category or
 * search, and endless paging that loads the next page whenever the scroll
 * container gets near its bottom. The Saved category loads nothing.
 */
export function useExploreFeed(scrollRef: RefObject<HTMLDivElement | null>) {
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [videos, setVideos] = useState<YoutubeVideo[]>([]);
  const [loading, setLoading] = useState<"first" | "more" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<CategoryId>(undefined);
  const [query, setQuery] = useState("");

  const keyRef = useRef<string | null>(null);
  const cursorRef = useRef<FeedCursor>(startCursor("", undefined));
  const busyRef = useRef(false);

  const load = useCallback(async (append: boolean) => {
    const apiKey = keyRef.current;
    const cursor = cursorRef.current;
    if (
      !apiKey ||
      busyRef.current ||
      cursor.categoryId === SAVED_CATEGORY_ID ||
      (append && cursor.done)
    ) {
      return;
    }
    busyRef.current = true;
    setLoading(append ? "more" : "first");
    if (!append) {
      setError(null);
    }
    try {
      const page = await fetchPage(apiKey, cursor);
      const next = applyPage(cursorRef.current, page);
      cursorRef.current = next.cursor;
      setVideos((prev) => (append ? [...prev, ...next.fresh] : next.fresh));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to load videos";
      if (append) {
        toast.error(message);
      } else {
        setError(message);
        setVideos([]);
      }
    } finally {
      busyRef.current = false;
      setLoading(null);
    }
  }, []);

  /** Starts the feed over from its first page. */
  const restart = useCallback(
    (nextQuery: string, categoryId: string | undefined) => {
      cursorRef.current = startCursor(nextQuery, categoryId);
      setQuery(nextQuery);
      load(false);
    },
    [load]
  );

  useEffect(() => {
    getYoutubeApiKey().then((key) => {
      keyRef.current = key;
      setApiKey(key);
      if (key) {
        restart("", undefined);
      }
    });
  }, [restart]);

  const loadMoreIfNearBottom = useCallback(() => {
    const el = scrollRef.current;
    if (busyRef.current || !el) {
      return;
    }
    if (el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX) {
      load(true);
    }
  }, [load, scrollRef]);

  // After each load, keep loading while the page does not fill the view.
  useEffect(() => {
    if (loading === null) {
      loadMoreIfNearBottom();
    }
  }, [loading, loadMoreIfNearBottom]);

  return {
    apiKey,
    videos,
    isLoading: loading === "first",
    isLoadingMore: loading === "more",
    error,
    category,
    /** The submitted search, "" while browsing a category. */
    query,
    selectCategory: (id: CategoryId) => {
      setCategory(id);
      if (id === SAVED_CATEGORY_ID) {
        // Saved lists stored videos; the feed stops loading until another
        // category is picked, which starts it over.
        cursorRef.current = { ...cursorRef.current, query: "", categoryId: id };
        setQuery("");
      } else {
        restart("", id);
      }
    },
    search: (q: string) => restart(q, cursorRef.current.categoryId),
    clearSearch: () => restart("", cursorRef.current.categoryId),
    retry: () => load(false),
    loadMoreIfNearBottom,
  };
}
