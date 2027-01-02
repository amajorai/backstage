"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { createTabSlide } from "../lib/tab-slide";
import { MOBILE_QUERY } from "./use-mobile";

/**
 * Tabs that slide on a phone (lib/tab-slide.ts says what markup they need).
 *
 *   const slide = useTabSlide({ onTab, tab, tabs });
 *   bar:   <button data-tab={t} onClick={() => slide.to(t)} /> ...
 *          <span aria-hidden ref={slide.mark} />
 *   frame: <div ref={slide.frame}><div>
 *            {slide.panes.map((t) => <div data-pane={t} key={t}>...</div>)}
 *          </div></div>
 *
 * `onTab` must set `tab` at once. Where a route or the server decides it, keep
 * the choice in state here and let the route follow. `drag: false` is for
 * content where a finger has other work: then only a tap slides. `atEdge` lets
 * a list that scrolls to the side pass the finger on once it is at its end.
 */
export function useTabSlide<T extends string>(options: {
  atEdge?: boolean;
  drag?: boolean;
  onTab: (tab: T) => void;
  tab: T;
  tabs: readonly T[];
}) {
  const { tab, tabs } = options;
  const [beside, setBeside] = useState<string | null>(null);
  const mark = useRef<HTMLElement | null>(null);
  const now = useRef(options);
  useLayoutEffect(() => {
    now.current = options;
  });
  const [slide] = useState(() =>
    createTabSlide({
      atEdge: options.atEdge,
      beside: (next) => flushSync(() => setBeside(next)),
      drag: () => now.current.drag !== false,
      enabled: () => window.matchMedia(MOBILE_QUERY).matches,
      mark: () => mark.current,
      open: (next, old) =>
        flushSync(() => {
          setBeside(old);
          now.current.onTab(next as T);
        }),
      tab: () => now.current.tab,
      tabs: () => now.current.tabs,
    })
  );
  const frame = useCallback(
    (el: HTMLElement | null) => {
      if (!el) {
        return;
      }
      const detach = slide.attach(el);
      return () => {
        detach();
        setBeside(null);
      };
    },
    [slide]
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new tab is the reason to look
  useLayoutEffect(() => slide.show(), [slide, tab]);

  return {
    frame,
    mark,
    panes: tabs.filter((each) => each === tab || each === beside),
    to: slide.to as (tab: T) => void,
  };
}
