import { useCallback, useState } from "react";
import { usePersistedViewMode } from "@/hooks/use-persisted-view-mode";
import { toggleId } from "@/lib/id-set";
import { useRunningJob } from "@/lib/updates/running-jobs";

/**
 * Page state shared by the Archive and Trash pages: selection mode and the
 * selected ids, the search query, the persisted grid view mode and a busy
 * flag for batch actions.
 */
export function useRestorablePage(viewModeKey: string) {
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = usePersistedViewMode(viewModeKey, "4");
  const [isProcessing, setIsProcessing] = useState(false);
  useRunningJob(isProcessing, "A restore or delete");

  const toggleSelected = useCallback(
    (id: string) => setSelectedIds((prev) => toggleId(prev, id)),
    []
  );
  const selectIds = useCallback(
    (ids: string[]) => setSelectedIds(new Set(ids)),
    []
  );
  const enterSelectionMode = useCallback(() => setIsSelectionMode(true), []);
  const exitSelectionMode = useCallback(() => {
    setIsSelectionMode(false);
    setSelectedIds(new Set());
  }, []);

  /** Runs a batch action with `isProcessing` set until it settles. */
  const runBusy = useCallback(async (task: () => Promise<void>) => {
    setIsProcessing(true);
    try {
      await task();
    } finally {
      setIsProcessing(false);
    }
  }, []);

  return {
    isSelectionMode,
    selectedIds,
    toggleSelected,
    selectIds,
    enterSelectionMode,
    exitSelectionMode,
    searchQuery,
    setSearchQuery,
    viewMode,
    setViewMode,
    isProcessing,
    runBusy,
  };
}

export type RestorablePageState = ReturnType<typeof useRestorablePage>;
