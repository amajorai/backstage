// What the parts of one recorder store share: the zustand `set` and `get`,
// the native deps, the mutable bookkeeping of the running session that is not
// part of the state, and the few steps every part takes.

import type { StoreApi } from "zustand";
import type { RecordingSession } from "@/studio/lib/native";
import type { FinishRecordingOutput } from "@/studio/recorder/finish-recording";
import {
  type RecorderEvent,
  transition,
} from "@/studio/recorder/recorder-phase";
import { INITIAL_DROPPED_FRAMES } from "@/studio/recorder/recording-math";
import type {
  WebviewTrackKind,
  WebviewTracks,
} from "@/studio/recorder/use-webview-tracks";
import type {
  RecorderDeps,
  RecorderState,
} from "@/studio/stores/recorder-store/types";

/** The state of one take, cleared when it ends. */
export const SESSION_RESET = {
  session: null,
  projectName: null,
  countdownEndEpochMs: null,
  countdownRemaining: 0,
  starting: false,
  status: null,
  statusReceivedAtMs: 0,
  dropped: INITIAL_DROPPED_FRAMES,
  actionError: null,
  systemAudioNotice: null,
} as const;

interface RecorderRuntime {
  /** Bumped on every new session and on cancel; stale async steps check it. */
  sessionToken: number;
  tracks: WebviewTracks | null;
  /** True while the webview recorders are paused. */
  tracksPaused: boolean;
  /** True when the take began before a reload of the page. */
  restored: boolean;
  /** A cancel or discard still cleaning up; a new start waits for it. */
  settling: Promise<void>;
  /** `startRecording` call that has not answered yet. */
  pendingSession: Promise<RecordingSession> | null;
  deviceTokens: Record<WebviewTrackKind, number>;
  recordedListeners: Set<(output: FinishRecordingOutput) => void>;
  unlisten: (() => void) | null;
  unlistenSystemAudio: (() => void) | null;
  connecting: Promise<void> | null;
}

export interface RecorderContext {
  set: StoreApi<RecorderState>["setState"];
  get: StoreApi<RecorderState>["getState"];
  deps: RecorderDeps;
  runtime: RecorderRuntime;
  /** Applies an event when it is legal now. Returns whether it was. */
  move: (event: RecorderEvent) => boolean;
  /** Starts a new session token (stale async steps of the old one stop). */
  nextSession: () => number;
  /** Pauses or resumes the webview recorders, when they are not already. */
  pauseTracks: (paused: boolean) => void;
  /** Pauses or resumes the webview recorders and the phase with them. */
  follow: (event: "pause" | "resume") => void;
}

export const createRecorderContext = (
  set: RecorderContext["set"],
  get: RecorderContext["get"],
  deps: RecorderDeps
): RecorderContext => {
  const runtime: RecorderRuntime = {
    sessionToken: 0,
    tracks: null,
    tracksPaused: false,
    restored: false,
    settling: Promise.resolve(),
    pendingSession: null,
    deviceTokens: { camera: 0, microphone: 0 },
    recordedListeners: new Set(),
    unlisten: null,
    unlistenSystemAudio: null,
    connecting: null,
  };
  const move = (event: RecorderEvent): boolean => {
    const next = transition(get().phase, event);
    if (next === null) {
      return false;
    }
    set({ phase: next });
    return true;
  };
  const nextSession = (): number => {
    runtime.sessionToken += 1;
    runtime.restored = false;
    return runtime.sessionToken;
  };
  const pauseTracks = (paused: boolean): void => {
    if (paused !== runtime.tracksPaused) {
      runtime.tracksPaused = paused;
      runtime.tracks?.[paused ? "pause" : "resume"]();
    }
  };
  const follow = (event: "pause" | "resume"): void => {
    pauseTracks(event === "pause");
    move(event);
  };
  return { set, get, deps, runtime, move, nextSession, pauseTracks, follow };
};
