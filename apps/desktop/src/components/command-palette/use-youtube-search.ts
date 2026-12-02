import { useEffect, useState } from "react";
import { searchVideos, type YoutubeVideo } from "@/lib/youtube-api";

const MIN_QUERY_LENGTH = 2;
const DEBOUNCE_MS = 500;
const MAX_RESULTS = 6;

/** YouTube search for the palette query, debounced; idle below two characters. */
export function useYoutubeSearch(apiKey: string, search: string) {
  const [results, setResults] = useState<YoutubeVideo[]>([]);
  const [loading, setLoading] = useState(false);
  const query = search.trim();

  useEffect(() => {
    if (query.length < MIN_QUERY_LENGTH) {
      setResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const { videos } = await searchVideos(apiKey, query, MAX_RESULTS);
        setResults(videos);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [apiKey, query]);

  return { results, loading };
}
