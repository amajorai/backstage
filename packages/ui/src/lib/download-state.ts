/**
 * What a page really knows about a download it starts. The browser fetches
 * the file by itself and never tells the page how far it is or whether it
 * finished, so there is no progress here and no "done".
 */
export type DownloadPhase = "offline" | "ready" | "started";

export interface DownloadState {
  phase: DownloadPhase;
  /** How many times the visitor started it. After the first, help shows. */
  starts: number;
}

export type DownloadEvent = "offline" | "online" | "settled" | "started";

export const READY: DownloadState = { phase: "ready", starts: 0 };

/** How long the button says "started" before it is ready again. */
export const STARTED_MS = 6000;

export function downloadState(
  state: DownloadState,
  event: DownloadEvent
): DownloadState {
  if (event === "started") {
    return { phase: "started", starts: state.starts + 1 };
  }
  if (event === "offline") {
    return { ...state, phase: "offline" };
  }
  // "settled" only ends a start, and "online" only ends being offline.
  const ends = event === "settled" ? "started" : "offline";
  return state.phase === ends ? { ...state, phase: "ready" } : state;
}

/** The parts of a click that say what the browser will do with the link. */
export interface DownloadPress {
  altKey: boolean;
  button: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

/**
 * What a click on the link means. "leave" is a click the browser handles in
 * its own way (a new tab, a save dialog), which the button stays out of.
 */
export function pressOutcome(
  press: DownloadPress,
  online: boolean
): "leave" | "offline" | "started" {
  if (
    press.button !== 0 ||
    press.altKey ||
    press.ctrlKey ||
    press.metaKey ||
    press.shiftKey
  ) {
    return "leave";
  }
  return online ? "started" : "offline";
}

/** What the line under the button is about. */
export function helpPhase({ phase, starts }: DownloadState): DownloadPhase {
  if (phase === "offline") {
    return "offline";
  }
  return starts > 0 ? "started" : "ready";
}
