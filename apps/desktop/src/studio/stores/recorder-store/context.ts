// What the parts of one recorder store share: the zustand `set` and `get`,
// the native deps, and the mutable bookkeeping of the running session that is
// not part of the state.

import type { StoreApi } from "zustand";
import type { RecordingSession } from "@/studio/lib/native";
import type { FinishRecordingOutput } from "@/studio/recorder/finish-recording";
import {
  type RecorderEvent,
  transition,
} from "@/studio/recorder/recorder-phase";
import type {
  WebviewTrackKind,
  WebviewTracks,
} from "@/studio/recorder/use-webview-tracks";
import type {
  RecorderDeps,
  RecorderState,
} from "@/studio/stores/recorder-store/types";

export interface RecorderRuntime {
  /** Bumped on every new session and on cancel; stale async steps check it. */
  sessionToken: number;
  tracks: WebviewTracks | null;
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

export const createRecorderRuntime = (): RecorderRuntime => ({
  sessionToken: 0,
  tracks: null,
  settling: Promise.resolve(),
  pendingSession: null,
  deviceTokens: {
    camera: 0,
    microphone: 0,
  },
  recordedListeners: new Set<(output: FinishRecordingOutput) => void>(),
  unlisten: null,
  unlistenSystemAudio: null,
  connecting: null,
});

export interface RecorderContext {
  set: StoreApi<RecorderState>["setState"];
  get: StoreApi<RecorderState>["getState"];
  deps: RecorderDeps;
  runtime: RecorderRuntime;
  /** Applies an event when it is legal now. Returns whether it was. */
  move: (event: RecorderEvent) => boolean;
}

export const createRecorderContext = (
  set: RecorderContext["set"],
  get: RecorderContext["get"],
  deps: RecorderDeps,
  runtime: RecorderRuntime
): RecorderContext => {
  const move = (event: RecorderEvent): boolean => {
    const next = transition(get().phase, event);
    if (next === null) {
      return false;
    }
    set({ phase: next });
    return true;
  };
  return { set, get, deps, runtime, move };
};
