// Ctrl+Tab, Ctrl+1 to 9, Ctrl+\, Ctrl+Shift+T and Ctrl+W.
import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { shortcutKey } from "@/lib/shortcut-key";
import { requestCloseTab } from "@/stores/tab-close";
import { useTabsStore } from "@/stores/use-tabs-store";

const DIGIT_KEY = /^[1-9]$/;

/** Browser convention: Ctrl+1..8 jump to that tab, Ctrl+9 to the last. */
function tabForDigit<T>(tabs: readonly T[], key: string): T | undefined {
  if (!DIGIT_KEY.test(key)) {
    return;
  }
  const n = Number(key);
  return n === 9 ? tabs.at(-1) : tabs[n - 1];
}

/** Returns the tab that Ctrl+Tab points at while Ctrl is held. */
export function useTabShortcuts(): string | null {
  const [ctrlTabPendingId, setCtrlTabPendingId] = useState<string | null>(null);
  const ctrlTabPendingIdRef = useRef<string | null>(null);
  const ctrlTabLastTimeRef = useRef<number>(0);
  const tabs = useTabsStore((s) => s.tabs);
  const activeTabId = useTabsStore((s) => s.activeTabId);
  const setActiveTab = useTabsStore((s) => s.setActiveTab);
  const reopenClosedTab = useTabsStore((s) => s.reopenClosedTab);
  const toggleSplit = useTabsStore((s) => s.toggleSplit);

  // Stable refs so the keyboard handler never goes stale
  const tabsRef = useRef(tabs);
  const activeTabIdRef = useRef(activeTabId);
  tabsRef.current = tabs;
  activeTabIdRef.current = activeTabId;
  ctrlTabPendingIdRef.current = ctrlTabPendingId;

  // Keyboard shortcuts. They use refs so the handler is registered once
  useLayoutEffect(() => {
    const pointAtNextTab = (backwards: boolean) => {
      const openTabs = tabsRef.current;
      const now = performance.now();
      if (openTabs.length === 0 || now - ctrlTabLastTimeRef.current < 80) {
        return;
      }
      ctrlTabLastTimeRef.current = now;
      const currentId = ctrlTabPendingIdRef.current ?? activeTabIdRef.current;
      const idx = openTabs.findIndex((t) => t.id === currentId);
      const next = backwards ? idx - 1 + openTabs.length : idx + 1;
      const nextId = openTabs[next % openTabs.length].id;
      ctrlTabPendingIdRef.current = nextId;
      flushSync(() => setCtrlTabPendingId(nextId));
    };

    const closeActiveTab = () => {
      if (activeTabIdRef.current) {
        requestCloseTab(activeTabIdRef.current);
      }
    };

    /** What a key does together with Ctrl, or nothing. */
    const actionFor = (e: KeyboardEvent): (() => void) | undefined => {
      if (e.key === "Tab") {
        return () => pointAtNextTab(e.shiftKey);
      }
      const key = shortcutKey(e);
      if (e.shiftKey && key === "t") {
        return reopenClosedTab;
      }
      if (!e.shiftKey && key === "w") {
        return closeActiveTab;
      }
      if (e.shiftKey || e.altKey) {
        return;
      }
      if (e.key === "\\") {
        return toggleSplit;
      }
      const target = tabForDigit(tabsRef.current, e.key);
      return target && (() => setActiveTab(target.id));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const action = e.ctrlKey ? actionFor(e) : undefined;
      if (action) {
        e.preventDefault();
        action();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== "Control") {
        return;
      }
      const pendingId = ctrlTabPendingIdRef.current;
      if (pendingId) {
        setActiveTab(pendingId);
        ctrlTabPendingIdRef.current = null;
        setCtrlTabPendingId(null);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [setActiveTab, reopenClosedTab, toggleSplit]);

  return ctrlTabPendingId;
}
