// Reports of errors in the capture windows, the same way and under the same
// Diagnostic Logging switch and limits as the main window's
// (`lib/problem-report.ts`). Only the page name differs. No store here: a
// capture window stays small.

import type { HudView } from "@/capture/hud/hud-model";
import { appTrail } from "@/lib/app-trail";
import { listenForErrors } from "@/lib/listen-for-errors";
import { reportUncaught } from "@/lib/problem-report";

export type CapturePage = "capture-overlay" | "capture-toolbar";

/** What a report calls the window, by the hash it was opened with. */
export const capturePage = (hash: string): CapturePage =>
  hash === "#overlay" ? "capture-overlay" : "capture-toolbar";

/** Called once, before the window is drawn. */
export function startCaptureErrors(page: CapturePage): void {
  appTrail.notePage(page);
  listenForErrors(window, reportUncaught);
}

/** The countdown is a face of the toolbar; a report tells them apart. */
export function noteToolbarView(view: HudView): void {
  appTrail.notePage(
    view === "countdown" ? "capture-countdown" : "capture-toolbar"
  );
}
