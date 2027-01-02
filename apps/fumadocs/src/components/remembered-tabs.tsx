"use client";

import { useTabSlide } from "@repo/ui/hooks/use-tab-slide";
import {
  Tab,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "fumadocs-ui/components/tabs";
import {
  type ComponentProps,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";

type TabsProps = ComponentProps<typeof Tabs>;

/** The tabs whose text is on the page: one, and two while they slide. */
const PanesContext = createContext<readonly string[] | null>(null);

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

/** The text of one tab, in RememberedTabs or in fumadocs' own. */
export function RememberedTab({
  children,
  value,
  ...props
}: ComponentProps<typeof Tab>) {
  const panes = useContext(PanesContext);
  if (!(panes && value)) {
    return (
      <Tab value={value} {...props}>
        {children}
      </Tab>
    );
  }
  const tab = tabValue(value);
  const shown = panes.includes(tab);
  return (
    <TabsContent
      className={shown ? "data-[state=inactive]:block" : undefined}
      data-pane={tab}
      forceMount={shown || undefined}
      value={tab}
      {...props}
    >
      {children}
    </TabsContent>
  );
}

function ItemTabs({
  children,
  items,
  ...props
}: TabsProps & { items: string[] }) {
  const key = tabsKey(items);
  // The key carries every value, so the effects below depend on it alone and
  // not on the items array, which an MDX page makes anew on each render.
  const values = key.slice(KEY_PREFIX.length).split("|");
  const first = Math.min(props.defaultIndex ?? 0, values.length - 1);
  const [value, setValue] = useState(values[first]);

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

  // On a phone this set slides. The others on the page change at once.
  const slide = useTabSlide({ onTab: choose, tab: value, tabs: values });

  // fumadocs' Tabs keeps its own pick unless it is handed one; its types
  // leave these two props out, but it passes them on to the tab list.
  const controlled = {
    value,
    onValueChange: slide.to,
  } as unknown as Partial<TabsProps>;

  return (
    <Tabs {...props} {...controlled}>
      <TabsList className="group/slide relative">
        {props.label ? (
          <span className="my-auto me-auto font-medium text-sm">
            {props.label}
          </span>
        ) : null}
        {items.map((item) => (
          <TabsTrigger
            className="pointer-coarse:outline-none group-data-sliding/slide:border-transparent!"
            data-tab={tabValue(item)}
            key={item}
            value={tabValue(item)}
          >
            {item}
          </TabsTrigger>
        ))}
        <span
          aria-hidden="true"
          className="invisible absolute bottom-0 h-px bg-fd-primary group-data-sliding/slide:visible"
          ref={slide.mark}
        />
      </TabsList>
      <div
        className="scroll-mt-[calc(var(--fd-banner-height)+90px)] rounded-xl bg-fd-background max-md:touch-pan-y max-md:touch-pinch-zoom"
        ref={slide.frame}
      >
        <div>
          <PanesContext value={slide.panes}>{children}</PanesContext>
        </div>
      </div>
    </Tabs>
  );
}
