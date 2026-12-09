// Which pages can be opened. Pure, so it is unit-tested
// (`__tests__/page-availability.test.ts`).

import type { PageId } from "@/stores/use-tabs-store";

/**
 * Pages that are not finished. Their code stays so they can be finished, but
 * nothing opens them: not the new tab menu, not an agent, not a tab saved
 * by an older version.
 * - Sessions ("ai-projects"): a branch does not use the image it branches
 *   from, and the generate panel does not fit its column.
 * - My Channel: Analytics fails with a YouTube API error, and the thumbnail
 *   upload dialog scrolls sideways.
 */
const UNFINISHED_PAGES: ReadonlySet<string> = new Set<PageId>([
  "ai-projects",
  "my-channel",
]);

/** False for a page that is not finished (see above). */
export const isPageOpenable = (page: string): boolean =>
  !UNFINISHED_PAGES.has(page);

/** The order the tab strip's "+" menu offers pages in. */
const MENU_ORDER: readonly PageId[] = [
  "gallery",
  "ai-generate",
  "ai-projects",
  "my-channel",
  "explore",
  "archive",
  "trash",
  // Not a tab: it opens the Settings dialog.
  "settings",
];

/** Pages the "+" menu offers, in order. */
export const NEW_TAB_MENU_PAGES: readonly PageId[] =
  MENU_ORDER.filter(isPageOpenable);
