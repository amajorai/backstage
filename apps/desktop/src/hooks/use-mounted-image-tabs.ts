import { useState } from "react";

/**
 * Image tabs whose editor is mounted: every one that has been on screen,
 * minus the closed ones. An editor stays mounted while its tab is open, out
 * of sight or not, so a tab switch or a split change never reloads it.
 * Returns `mounted` itself when nothing changed.
 */
export const nextMountedImageTabs = (
  mounted: ReadonlySet<string>,
  imageTabIds: readonly string[],
  shownTabIds: readonly string[]
): ReadonlySet<string> => {
  const open = new Set(imageTabIds);
  const next = new Set<string>();
  for (const id of mounted) {
    if (open.has(id)) {
      next.add(id);
    }
  }
  for (const id of shownTabIds) {
    if (open.has(id)) {
      next.add(id);
    }
  }
  if (next.size === mounted.size && [...next].every((id) => mounted.has(id))) {
    return mounted;
  }
  return next;
};

/**
 * Every image tab has its own editor (and editor store). It mounts the first
 * time the tab is on screen and then stays mounted, also out of sight, so
 * coming back keeps its in-memory UI state (zoom, scroll, selection). A
 * closed tab drops out, which unmounts its editor.
 */
export const useMountedImageTabs = (
  imageTabIds: readonly string[],
  shownTabIds: readonly string[]
): ReadonlySet<string> => {
  const [mounted, setMounted] = useState<ReadonlySet<string>>(() => new Set());
  const next = nextMountedImageTabs(mounted, imageTabIds, shownTabIds);
  if (next !== mounted) {
    setMounted(next);
  }
  return next;
};
