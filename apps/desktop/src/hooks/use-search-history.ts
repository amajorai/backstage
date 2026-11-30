import { useMemo } from "react";
import { matchSearchHistory } from "@/lib/search-history-match";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import {
  type SearchHistoryContext,
  useSearchHistoryStore,
} from "@/stores/use-search-history-store";

const NO_HISTORY: string[] = [];

/**
 * Saved searches of one context matched against the typed query, plus save,
 * remove and clear. Without a context (or with history turned off in
 * Settings) nothing is suggested and nothing is saved.
 */
export function useSearchHistory(
  context: SearchHistoryContext | undefined,
  query: string
) {
  const enabled = useAppSettingsStore((s) => s.saveSearchHistory);
  const history = useSearchHistoryStore((s) =>
    context ? s.histories[context] : NO_HISTORY
  );
  const store = useSearchHistoryStore.getState;

  const match = useMemo(
    () => matchSearchHistory(history, query, enabled && context !== undefined),
    [history, query, enabled, context]
  );

  return {
    ...match,
    save: (q: string) => {
      if (context && enabled && q.trim()) {
        store().addSearch(context, q.trim());
      }
    },
    remove: (q: string) => context && store().removeSearch(context, q),
    clear: () => context && store().clearHistory(context),
  };
}
