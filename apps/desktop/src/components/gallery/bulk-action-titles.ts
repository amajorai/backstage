import { countLabel } from "@/lib/count-label";

const items = (count: number) => countLabel(count, "item");

/**
 * The toast titles of the gallery's bulk actions (`use-bulk-actions.ts`) for
 * `count` selected projects, with "item" or "items" to match the count.
 */
export const bulkActionTitle = {
  duplicated: (count: number) => `Duplicated ${items(count)}`,
  trashed: (count: number) => `Moved ${items(count)} to trash`,
  archived: (count: number) => `Archived ${items(count)}`,
  queuedBackgroundRemoval: (count: number) =>
    `Added ${items(count)} to processing queue`,
  queuedColorBackground: (count: number) =>
    `Added ${items(count)} to color background queue`,
  queuedRename: (count: number) => `Added ${items(count)} to rename queue`,
};
