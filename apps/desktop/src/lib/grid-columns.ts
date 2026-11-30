import type { ViewMode } from "@/App";

/** Tailwind grid column class for each gallery-style view mode. */
export const GRID_COLUMNS: Record<ViewMode, string> = {
  "3": "grid-cols-3",
  "4": "grid-cols-4",
  "5": "grid-cols-5",
  row: "grid-cols-1",
};
