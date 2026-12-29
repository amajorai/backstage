// Listens for errors and promises nobody caught in the main window, and
// remembers which page is open, for the reports (`problem-report.ts`). Errors
// while drawing the page come through `AppErrorBoundary` instead.

import { appTrail } from "@/lib/app-trail";
import { reportUncaught } from "@/lib/problem-report";
import { type TabEntry, useTabsStore } from "@/stores/use-tabs-store";

type Report = typeof reportUncaught;

/** What a report calls a tab: its page, or `project` or `video`, never a name. */
export function tabPage(tab: TabEntry | undefined): string {
  if (!tab) {
    return "gallery";
  }
  return tab.kind === "page" ? tab.page : tab.kind;
}

/** Reports what `target` did not catch. Returns the way to stop. */
export function listenForErrors(
  target: EventTarget,
  report: Report
): () => void {
  const onError = (event: Event): void => {
    const { error, message } = event as ErrorEvent;
    report("error", error ?? message);
  };
  const onRejection = (event: Event): void => {
    report("rejection", (event as PromiseRejectionEvent).reason);
  };
  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);
  return () => {
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onRejection);
  };
}

function notePage(): void {
  try {
    const { activeTabId, tabs } = useTabsStore.getState();
    appTrail.notePage(tabPage(tabs.find((tab) => tab.id === activeTabId)));
  } catch {
    // The trail must never be what breaks the app.
  }
}

/** Called once, before the app is drawn. */
export function startErrorCapture(): void {
  listenForErrors(window, reportUncaught);
  notePage();
  useTabsStore.subscribe(notePage);
}
