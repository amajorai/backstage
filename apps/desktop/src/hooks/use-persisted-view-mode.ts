import { useState } from "react";
import type { ViewMode } from "@/App";

const VALID_MODES = new Set<string>(["3", "4", "5", "row"]);

/** The view mode saved under `key`, or `fallback` when none valid is saved. */
export function readViewMode(key: string, fallback: ViewMode): ViewMode {
  try {
    const stored = localStorage.getItem(key);
    return stored && VALID_MODES.has(stored) ? (stored as ViewMode) : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Saves the view mode. A full or blocked storage only loses the choice for
 * the next start; the grid still switches now.
 */
export function saveViewMode(key: string, mode: ViewMode): void {
  try {
    localStorage.setItem(key, mode);
  } catch {
    // Not remembered, but still shown.
  }
}

export function usePersistedViewMode(key: string, defaultMode: ViewMode) {
  const [viewMode, setViewModeState] = useState<ViewMode>(() =>
    readViewMode(key, defaultMode)
  );

  const setViewMode = (mode: ViewMode) => {
    saveViewMode(key, mode);
    setViewModeState(mode);
  };

  return [viewMode, setViewMode] as const;
}
