import { useContext, useEffect } from "react";
import { PaneTabContext } from "@/components/workspace/pane-tab";
import { listenForShortcuts } from "@/lib/listen-for-shortcuts";
import type { Shortcut } from "@/lib/shortcut-match";

/**
 * The keyboard shortcuts of a page, live while the page is in front: see
 * `listenForShortcuts` for when a press is left alone. Inside a
 * `WorkspacePane` the page is in front while its tab has the focus.
 */
export function useShortcuts(shortcuts: Shortcut[]) {
  const tabId = useContext(PaneTabContext);
  useEffect(() => listenForShortcuts(shortcuts, tabId), [shortcuts, tabId]);
}
