"use client";

import type { SharedProps } from "fumadocs-ui/components/dialog/search";
import { type ComponentType, useCallback, useEffect, useState } from "react";
import { whenIdle } from "@/lib/when-idle";

/**
 * The search dialog, kept out of the first download of every page. Its code
 * comes once the page has loaded and gone quiet, or right away when the
 * visitor opens the search before that.
 */
export function DocsSearchDialog(props: SharedProps) {
  const { onOpenChange, open } = props;
  const [Panel, setPanel] = useState<ComponentType<SharedProps> | null>(null);

  const load = useCallback(async () => {
    const { SearchPanel } = await import("./search-panel");
    // Wrapped, because React calls a bare function given to a setter.
    setPanel(() => SearchPanel);
  }, []);

  useEffect(
    () =>
      whenIdle(() => {
        // Asked for again when the search is opened.
        load().catch(() => undefined);
      }),
    [load]
  );

  useEffect(() => {
    if (open && !Panel) {
      // Closed again when it cannot be had, so the next press tries anew.
      load().catch(() => onOpenChange(false));
    }
  }, [load, onOpenChange, open, Panel]);

  return Panel ? <Panel {...props} /> : null;
}
