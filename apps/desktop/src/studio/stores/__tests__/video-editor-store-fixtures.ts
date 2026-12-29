// Shared clock, fakes and fixtures of the video editor store tests.

import { afterEach, beforeEach } from "bun:test";
import {
  createVideoEditorStore,
  type VideoEditorStore,
} from "@/studio/stores/video-editor-store";
import {
  type CursorTrackFile,
  createDefaultEdit,
  type RecordingProject,
  STUDIO_PROJECT_SCHEMA_VERSION,
  type ZoomSegment,
} from "@/studio/types";

// The autosave runs on setTimeout. A manual clock replaces the global timer
// functions for each test, so nothing here waits on real time.

interface PendingTimer {
  id: number;
  at: number;
  run: () => void;
}

let now = 0;
let timerId = 0;
let timers: PendingTimer[] = [];
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;

const fakeSetTimeout = ((run: () => void, delay?: number) => {
  timerId += 1;
  timers.push({ id: timerId, at: now + (delay ?? 0), run });
  return timerId;
}) as unknown as typeof setTimeout;

const fakeClearTimeout = ((id?: number) => {
  timers = timers.filter((timer) => timer.id !== id);
}) as unknown as typeof clearTimeout;

/** Moves the clock and runs every timer that is due, in time order. */
export const advance = (ms: number): void => {
  now += ms;
  for (;;) {
    const due = timers
      .filter((timer) => timer.at <= now)
      .sort((a, b) => a.at - b.at)[0];
    if (!due) {
      return;
    }
    timers = timers.filter((timer) => timer !== due);
    due.run();
  }
};

/** Lets pending promise callbacks run, without any timer. */
export const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn++) {
    await Promise.resolve();
  }
};

/** Installs the manual clock for every test of the calling file. */
export const installManualClock = (): void => {
  beforeEach(() => {
    now = 0;
    timers = [];
    globalThis.setTimeout = fakeSetTimeout;
    globalThis.clearTimeout = fakeClearTimeout;
  });

  afterEach(() => {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  });
};

/** Timers that have not run yet. */
export const pendingTimerCount = (): number => timers.length;

export const DURATION = 10_000;

export const makeProject = (): RecordingProject => {
  const edit = createDefaultEdit(DURATION);
  edit.clips = [{ id: "c1", sourceStart: 0, sourceEnd: DURATION, speed: 1 }];
  return {
    schemaVersion: STUDIO_PROJECT_SCHEMA_VERSION,
    id: "p1",
    name: "Demo",
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    kind: "recording",
    sources: {
      display: {
        path: "display.mp4",
        width: 1920,
        height: 1080,
        fps: 60,
        durationMs: DURATION,
        offsetMs: 0,
      },
    },
    edit,
  };
};

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
}

export const deferred = (): Deferred => {
  let resolve: () => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};

interface SaveCall {
  dir: string;
  project: RecordingProject;
}

export const setup = (
  options: {
    cursorTrack?: CursorTrackFile | null;
    gate?: () => Promise<void>;
  } = {}
) => {
  const saves: SaveCall[] = [];
  let saveCount = 0;
  const store: VideoEditorStore = createVideoEditorStore({
    projectDir: "/rec/p1",
    project: makeProject(),
    cursorTrack: options.cursorTrack ?? null,
    media: {
      display: "asset://display.mp4",
      camera: null,
      microphone: null,
      systemAudio: null,
    },
    saveFn: async (dir, project) => {
      saves.push({ dir, project });
      saveCount += 1;
      await options.gate?.();
      return {
        ...project,
        updatedAt: `2026-11-30T00:00:0${saveCount}.000Z`,
      };
    },
  });
  return { store, saves };
};

export const zoom = (
  id: string,
  start: number,
  end: number,
  origin: ZoomSegment["origin"] = "manual"
): ZoomSegment => ({
  id,
  start,
  end,
  scale: 2,
  focus: { mode: "fixed", x: 0.5, y: 0.5 },
  origin,
});
