// The recorder's phases and the legal moves between them. Pure: the store
// asks `transition` before every change and ignores an illegal move (a double
// click on Stop, a late native event), so the phase can never go backwards.

import type { RecordingPhase } from "@/studio/lib/native";

export type RecorderPhase =
  | "idle"
  | "setup"
  | "countdown"
  | "recording"
  | "paused"
  | "finishing"
  | "error";

export type RecorderEvent =
  /** The record dialog opened. */
  | "open"
  /** The record dialog closed without recording. */
  | "close"
  /** Start was pressed: ffmpeg starts and the countdown runs. */
  | "start"
  /** The countdown was cancelled; back to the dialog. */
  | "cancelCountdown"
  /** The countdown ended and the first frame exists. */
  | "began"
  | "pause"
  | "resume"
  | "stop"
  /** The project was written. */
  | "finished"
  /** The session was thrown away during recording. */
  | "discard"
  /** The take was thrown away to record again with the same setup. */
  | "restart"
  /** The page was reloaded and found a take still running. */
  | "restore"
  | "fail";

const TRANSITIONS: Record<
  RecorderEvent,
  { from: readonly RecorderPhase[]; to: RecorderPhase }
> = {
  open: { from: ["idle", "error"], to: "setup" },
  close: { from: ["setup", "error"], to: "idle" },
  start: { from: ["setup"], to: "countdown" },
  cancelCountdown: { from: ["countdown"], to: "setup" },
  began: { from: ["countdown"], to: "recording" },
  pause: { from: ["recording"], to: "paused" },
  resume: { from: ["paused"], to: "recording" },
  stop: { from: ["recording", "paused"], to: "finishing" },
  finished: { from: ["finishing"], to: "idle" },
  discard: { from: ["recording", "paused"], to: "idle" },
  restart: { from: ["recording", "paused"], to: "setup" },
  restore: { from: ["idle", "setup"], to: "recording" },
  fail: {
    from: ["setup", "countdown", "recording", "paused", "finishing"],
    to: "error",
  },
};

/** The phase after an event, or null when the event is not legal now. */
export const transition = (
  phase: RecorderPhase,
  event: RecorderEvent
): RecorderPhase | null => {
  const rule = TRANSITIONS[event];
  return rule.from.includes(phase) ? rule.to : null;
};

/** True while a native session exists (or is being started or finished). */
export const hasSession = (phase: RecorderPhase): boolean =>
  phase === "countdown" ||
  phase === "recording" ||
  phase === "paused" ||
  phase === "finishing";

/** True while the recording bar must be on screen. */
export const showsRecordingBar = (phase: RecorderPhase): boolean =>
  phase === "recording" || phase === "paused" || phase === "finishing";

/**
 * True when the record dialog must come up for this phase change: a
 * countdown that began without it (Restart on the recording bar) shows in
 * the dialog, where Escape cancels it.
 */
export const opensRecorderDialog = (
  before: RecorderPhase,
  after: RecorderPhase
): boolean => after === "countdown" && before !== "countdown";

/**
 * True when the record dialog must go for this phase change: the recording
 * that was started begins. A dialog opened while a take runs stays and says
 * that it waits, also when that take is paused and resumed.
 */
export const closesRecorderDialog = (
  before: RecorderPhase,
  after: RecorderPhase
): boolean =>
  after === "recording" && before !== "recording" && before !== "paused";

/**
 * What a native status means for the recorder phase. The native side can
 * pause or resume on its own (later: an agent tool or a tray menu), and can
 * end a session that crashed. Returns the event to apply, or null.
 */
export const eventFromNativePhase = (
  phase: RecorderPhase,
  nativePhase: RecordingPhase
): RecorderEvent | null => {
  if (phase === "recording" && nativePhase === "paused") {
    return "pause";
  }
  if (phase === "paused" && nativePhase === "recording") {
    return "resume";
  }
  const sessionGone = nativePhase === "idle";
  if (sessionGone && (phase === "recording" || phase === "paused")) {
    return "fail";
  }
  return null;
};
