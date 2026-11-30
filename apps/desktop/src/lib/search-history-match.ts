export interface SearchHistoryMatch {
  /** First history entry that starts with the query (for Tab completion), or "". */
  suggestion: string;
  /** The part of `suggestion` after what was typed, shown as ghost text. */
  ghostText: string;
  /** History entries containing the query, for the dropdown. */
  items: string[];
}

const NO_MATCH: SearchHistoryMatch = {
  suggestion: "",
  ghostText: "",
  items: [],
};

/** Matches a typed query against saved searches. Nothing matches while history is off. */
export function matchSearchHistory(
  history: string[],
  query: string,
  enabled: boolean
): SearchHistoryMatch {
  if (!enabled) {
    return NO_MATCH;
  }
  if (!query) {
    return { suggestion: "", ghostText: "", items: history };
  }
  const lower = query.toLowerCase();
  const suggestion =
    history.find((h) => h.toLowerCase().startsWith(lower)) ?? "";
  return {
    suggestion,
    ghostText: suggestion.slice(query.length),
    items: history.filter((h) => h.toLowerCase().includes(lower)),
  };
}
