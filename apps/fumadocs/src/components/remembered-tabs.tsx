"use client";

import { neighbour, useSwipe } from "@repo/ui/hooks/use-touch";
import { Tabs } from "fumadocs-ui/components/tabs";
import {
  type ComponentProps,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";

type TabsProps = ComponentProps<typeof Tabs>;

const SYNC_EVENT = "bs-tabs-change";
const KEY_PREFIX = "bs-tabs:";
const FIRST_SPACE = /\s/;

/** The value fumadocs gives a tab of `items` (lower case, a dash for a space). */
export function tabValue(item: string): string {
  return item.toLowerCase().replace(FIRST_SPACE, "-");
}

/** The storage key of a set of tabs: the same items share one choice. */
export function tabsKey(items: readonly string[]): string {
  return `${KEY_PREFIX}${items.map(tabValue).join("|")}`;
}

// Runs before paint in the browser, and quietly does nothing on the server.
const useBrowserLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Tabs that remember the reader's pick, such as Windows, macOS or Linux.
 * Every set with the same items on every page shows the same pick, after a
 * reload, and after Back and Forward (a page the browser brings back from its
 * memory reads the pick again).
 */
export function RememberedTabs(props: TabsProps) {
  if (!props.items?.length) {
    // Tabs written out in full (no items) keep fumadocs' own behaviour.
    return <Tabs {...props} />;
  }
  return <ItemTabs {...props} items={props.items} />;
}

function ItemTabs({ items, ...props }: TabsProps & { items: string[] }) {
  const key = tabsKey(items);
  // The key carries every value, so the effects below depend on it alone and
  // not on the items array, which an MDX page makes anew on each render.
  const values = key.slice(KEY_PREFIX.length).split("|");
  const first = Math.min(props.defaultIndex ?? 0, values.length - 1);
  const [value, setValue] = useState<string | undefined>(values[first]);

  const read = useCallback(() => {
    const known = key.slice(KEY_PREFIX.length).split("|");
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(key);
    } catch {
      // Storage can be off (private windows); the first tab shows then.
    }
    setValue(saved !== null && known.includes(saved) ? saved : known[first]);
  }, [key, first]);

  useBrowserLayoutEffect(() => {
    read();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        read();
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) {
        read();
      }
    };
    const onSync = (event: Event) => {
      if ((event as CustomEvent<string>).detail === key) {
        read();
      }
    };
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("storage", onStorage);
    window.addEventListener(SYNC_EVENT, onSync);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(SYNC_EVENT, onSync);
    };
  }, [read, key]);

  const choose = (next: string) => {
    if (!values.includes(next)) {
      return;
    }
    setValue(next);
    try {
      window.localStorage.setItem(key, next);
    } catch {
      // Not saved; this page still shows the pick.
    }
    window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: key }));
  };

  // On a phone a swipe over the text goes to the tab next to it.
  const swipe = useSwipe((step) => {
    const next = neighbour(values, value, step);
    if (next) {
      choose(next);
    }
  });

  // fumadocs' Tabs keeps its own pick unless it is handed one; its types
  // leave these two props out, but it passes them on to the tab list.
  const controlled = {
    value,
    onValueChange: choose,
  } as unknown as Partial<TabsProps>;

  return <Tabs items={items} {...props} {...controlled} {...swipe} />;
}
