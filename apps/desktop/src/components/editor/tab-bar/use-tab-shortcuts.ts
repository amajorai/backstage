// Ctrl+Tab, Ctrl+1 to 9, Ctrl+\, Ctrl+Shift+T and Ctrl+W.
import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { isTabDirty, useTabsStore } from "@/stores/use-tabs-store";

const DIGIT_KEY = /^[1-9]$/;

/** Browser convention: Ctrl+1..8 jump to that tab, Ctrl+9 to the last. */
function tabForDigit<T>(tabs: readonly T[], key: string): T | undefined {
  if (!DIGIT_KEY.test(key)) {
    return;
  }
  const n = Number(key);
  return n === 9 ? tabs.at(-1) : tabs[n - 1];
}

interface TabShortcuts {
  /** Where each image tab's live history stands. */
  historyIndexes: Record<string, number>;
  /** Called instead of closing a tab with changes that are not saved. */
  onDirtyClose: (close: () => void) => void;
}

/** Returns the tab that Ctrl+Tab points at while Ctrl is held. */
export function useTabShortcuts({
  historyIndexes,
  onDirtyClose,
}: TabShortcuts): string | null {
  const [ctrlTabPendingId, setCtrlTabPendingId] = useState<string | null>(null);
  const ctrlTabPendingIdRef = useRef<string | null>(null);
  const ctrlTabLastTimeRef = useRef<number>(0);
  const tabs = useTabsStore((s) => s.tabs);
  const activeTabId = useTabsStore((s) => s.activeTabId);
  const setActiveTab = useTabsStore((s) => s.setActiveTab);
  const closeTab = useTabsStore((s) => s.closeTab);
  const reopenClosedTab = useTabsStore((s) => s.reopenClosedTab);
  const toggleSplit = useTabsStore((s) => s.toggleSplit);

  // Stable refs so the keyboard handler never goes stale
  const tabsRef = useRef(tabs);
  const activeTabIdRef = useRef(activeTabId);
  const historyIndexesRef = useRef(historyIndexes);
  tabsRef.current = tabs;
  activeTabIdRef.current = activeTabId;
  historyIndexesRef.current = historyIndexes;
  ctrlTabPendingIdRef.current = ctrlTabPendingId;
  const onDirtyCloseRef = useRef(onDirtyClose);
  onDirtyCloseRef.current = onDirtyClose;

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
      const tab = tabsRef.current.find((t) => t.id === activeTabIdRef.current);
      if (!tab) {
        return;
      }
      const close = () => closeTab(tab.id);
      if (
        tab.kind === "project" &&
        tab.savedHistoryIndex !== -1 &&
        isTabDirty(tab, historyIndexesRef.current[tab.id])
      ) {
        onDirtyCloseRef.current(close);
      } else {
        close();
      }
    };

    /** What a key does together with Ctrl, or nothing. */
    const actionFor = (e: KeyboardEvent): (() => void) | undefined => {
      if (e.key === "Tab") {
        return () => pointAtNextTab(e.shiftKey);
      }
      if (e.shiftKey && e.key === "T") {
        return reopenClosedTab;
      }
      if (e.key === "w") {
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
  }, [setActiveTab, reopenClosedTab, closeTab, toggleSplit]);

  return ctrlTabPendingId;
}
