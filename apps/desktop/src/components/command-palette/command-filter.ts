/** Prefix of YouTube result values; those rows were already searched remotely. */
export const YOUTUBE_VALUE_PREFIX = "yt-video-";

/**
 * cmdk filter: a row matches when every word of the query occurs in its
 * value or keywords (which include the visible label), so multi-word
 * queries like "check for updates" match. Returns cmdk's score, 1 or 0.
 */
export function filterCommand(
  value: string,
  query: string,
  keywords?: string[]
): number {
  if (!query) return 1;
  if (value.startsWith(YOUTUBE_VALUE_PREFIX)) return 1;
  const haystack = `${value} ${(keywords ?? []).join(" ")}`.toLowerCase();
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  return tokens.every((t) => haystack.includes(t)) ? 1 : 0;
}
