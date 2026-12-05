import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { outputDuration } from "@/studio/lib/timeline";
import { MIN_ZOOM_SEGMENT_MS } from "@/studio/lib/zoom";
import {
  AUTOSAVE_DELAY_MS,
  createVideoEditorStore,
  DEFAULT_PX_PER_SECOND,
  MAX_PX_PER_SECOND,
  MIN_PX_PER_SECOND,
  NEW_ZOOM_LENGTH_MS,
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
const advance = (ms: number): void => {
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
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn++) {
    await Promise.resolve();
  }
};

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

const DURATION = 10_000;

const makeProject = (): RecordingProject => {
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

const deferred = (): Deferred => {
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

const setup = (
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

const zoom = (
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

describe("transport and timeline view", () => {
  test("the playhead stays inside the video and ignores NaN", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().setPlayhead(4200);
    expect(state().playheadMs).toBe(4200);
    state().setPlayhead(-5);
    expect(state().playheadMs).toBe(0);
    state().setPlayhead(DURATION * 3);
    expect(state().playheadMs).toBe(DURATION);
    state().setPlayhead(Number.NaN);
    expect(state().playheadMs).toBe(0);
    state().setPlayhead(Number.POSITIVE_INFINITY);
    expect(state().playheadMs).toBe(0);
  });

  test("play at the end starts again from the beginning, mid video it does not", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().setPlayhead(DURATION);
    state().togglePlaying();
    expect(state().playing).toBe(true);
    expect(state().playheadMs).toBe(0);
    state().togglePlaying();
    state().setPlayhead(3000);
    state().setPlaying(true);
    expect(state().playheadMs).toBe(3000);
  });

  test("zoom level is clamped and a manual zoom ends fit mode", () => {
    const { store } = setup();
    const state = () => store.getState();
    expect(state().pxPerSecond).toBe(DEFAULT_PX_PER_SECOND);
    state().setPxPerSecond(1_000_000);
    expect(state().pxPerSecond).toBe(MAX_PX_PER_SECOND);
    state().setPxPerSecond(0);
    expect(state().pxPerSecond).toBe(MIN_PX_PER_SECOND);
    expect(state().timelineFitted).toBe(false);
  });

  test("a fitted timeline refits on resize, an unfitted one keeps its zoom", () => {
    const { store } = setup();
    const state = () => store.getState();
    // 10 s across 1032 px minus the 32 px margin is 100 px per second.
    state().setTimelineWidth(1032);
    expect(state().pxPerSecond).toBe(100);
    state().setTimelineWidth(532);
    expect(state().pxPerSecond).toBe(50);
    state().setPxPerSecond(300);
    state().setTimelineWidth(2032);
    expect(state().pxPerSecond).toBe(300);
    state().fitTimeline();
    expect(state().pxPerSecond).toBe(200);
    expect(state().timelineFitted).toBe(true);
  });

  test("fitting without a measured width changes nothing", () => {
    const { store } = setup();
    store.getState().fitTimeline();
    expect(store.getState().pxPerSecond).toBe(DEFAULT_PX_PER_SECOND);
  });
});

describe("clip edits and undo", () => {
  test("split at the playhead is one undo step and can be redone", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().setPlayhead(4000);
    state().splitAtPlayhead();
    expect(state().edit.clips.map((c) => [c.sourceStart, c.sourceEnd])).toEqual(
      [
        [0, 4000],
        [4000, DURATION],
      ]
    );
    expect(state().canUndo).toBe(true);
    expect(state().undoLabel).toBe("Split clip");
    expect(state().dirty).toBe(true);
    expect(state().saveState).toBe("pending");
    state().undo();
    expect(state().edit.clips).toHaveLength(1);
    expect(state().redoLabel).toBe("Split clip");
    state().redo();
    expect(state().edit.clips).toHaveLength(2);
  });

  test("shortening the video pulls the playhead back inside it", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().setPlayhead(9000);
    state().trimClipEnd("c1", 5000);
    expect(state().playheadMs).toBe(5000);
    state().setClipSpeed("c1", 2);
    expect(outputDuration(state().edit.clips)).toBe(2500);
    expect(state().playheadMs).toBe(2500);
  });

  test("trim start is clamped like the timeline does", () => {
    const { store } = setup();
    store.getState().trimClipStart("c1", -300);
    expect(store.getState().edit.clips[0].sourceStart).toBe(0);
    expect(store.getState().canUndo).toBe(false);
    store.getState().trimClipStart("c1", 1500);
    expect(store.getState().edit.clips[0].sourceStart).toBe(1500);
    expect(store.getState().undoLabel).toBe("Trim clip");
  });

  test("deleting the selected clip clears the selection", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().setPlayhead(5000);
    state().splitAtPlayhead();
    const second = state().edit.clips[1].id;
    state().select({ kind: "clip", id: second });
    state().removeSelection();
    expect(state().edit.clips.map((c) => c.id)).toEqual(["c1"]);
    expect(state().selection).toBeNull();
    // The last clip stays: deleting it is not an edit.
    state().select({ kind: "clip", id: "c1" });
    state().removeSelection();
    expect(state().edit.clips).toHaveLength(1);
    expect(state().selection).toEqual({ kind: "clip", id: "c1" });
  });

  test("undo of an edit drops a selection that no longer exists", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().setPlayhead(1000);
    state().addZoomAtPlayhead();
    const id = state().edit.zooms[0].id;
    expect(state().selection).toEqual({ kind: "zoom", id });
    state().undo();
    expect(state().edit.zooms).toEqual([]);
    expect(state().selection).toBeNull();
  });

  test("a drag inside begin and end is one undo step, saved only at the end", () => {
    const { store, saves } = setup();
    const state = () => store.getState();
    state().begin();
    state().updateFrame({ padding: 0.1 });
    state().updateFrame({ padding: 0.2 });
    state().updateFrame({ padding: 0.3 });
    expect(state().edit.frame.padding).toBe(0.3);
    expect(state().dirty).toBe(false);
    advance(AUTOSAVE_DELAY_MS * 10);
    expect(saves).toHaveLength(0);
    state().end("Change padding");
    expect(state().undoLabel).toBe("Change padding");
    expect(state().dirty).toBe(true);
    state().undo();
    expect(state().edit.frame.padding).toBe(makeProject().edit.frame.padding);
    expect(state().canUndo).toBe(false);
  });

  test("a drag that ends where it started adds no step and stays clean", () => {
    const { store } = setup();
    const state = () => store.getState();
    const padding = state().edit.frame.padding;
    state().begin();
    state().updateFrame({ padding: 0.3 });
    state().updateFrame({ padding });
    state().end("Change padding");
    expect(state().canUndo).toBe(false);
    expect(state().dirty).toBe(false);
  });

  test("setting groups each write their own part of the edit", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().updateCursor({ size: 3 });
    state().updateCamera({ corner: "top-left" });
    state().updateAudio({ muted: true });
    state().updateZoomSettings({ enabled: false });
    const { edit } = state();
    expect(edit.cursor.size).toBe(3);
    expect(edit.cursor.style).toBe("arrow");
    expect(edit.camera.corner).toBe("top-left");
    expect(edit.camera.shape).toBe("circle");
    expect(edit.audio.muted).toBe(true);
    expect(edit.audio.microphoneGain).toBe(1);
    expect(edit.zoom.enabled).toBe(false);
    expect(state().undoLabel).toBe("Change zoom settings");
  });

  test("rename trims and ignores empty or unchanged names", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().rename("   ");
    state().rename("Demo");
    expect(state().dirty).toBe(false);
    state().rename("  Launch video ");
    expect(state().project.name).toBe("Launch video");
    expect(state().dirty).toBe(true);
    // A name is not part of the edit history.
    expect(state().canUndo).toBe(false);
  });
});

describe("zoom segments", () => {
  test("a zoom added at the playhead starts at its source time, with a fixed centre without cursor data", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().setClipSpeed("c1", 2);
    // Output 1000 ms at 2x is source 2000 ms.
    state().setPlayhead(1000);
    state().addZoomAtPlayhead();
    const [added] = state().edit.zooms;
    expect(added.start).toBe(2000);
    expect(added.end).toBe(2000 + NEW_ZOOM_LENGTH_MS);
    expect(added.focus).toEqual({ mode: "fixed", x: 0.5, y: 0.5 });
    expect(added.origin).toBe("manual");
  });

  test("with cursor data a new zoom follows the cursor", () => {
    const { store } = setup({
      cursorTrack: {
        schemaVersion: 1,
        moves: [
          [0, 0.2, 0.2],
          [5000, 0.8, 0.8],
        ],
        clicks: [],
      },
    });
    store.getState().addZoomAtPlayhead();
    expect(store.getState().edit.zooms[0].focus).toEqual({ mode: "cursor" });
  });

  test("adding inside an existing zoom selects it instead of stacking one", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().applyEdit(
      (edit) => ({ ...edit, zooms: [zoom("z1", 1000, 3000)] }),
      "Seed"
    );
    state().setPlayhead(2000);
    state().addZoomAtPlayhead();
    expect(state().edit.zooms).toHaveLength(1);
    expect(state().selection).toEqual({ kind: "zoom", id: "z1" });
  });

  test("a new zoom stops at the next one and is refused when there is no room", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().applyEdit(
      (edit) => ({ ...edit, zooms: [zoom("z1", 2000, 3000)] }),
      "Seed"
    );
    state().setPlayhead(1000);
    state().addZoomAtPlayhead();
    const added = state().edit.zooms.find((z) => z.id !== "z1");
    expect(added?.start).toBe(1000);
    expect(added?.end).toBe(2000);
    // 100 ms before the end of the recording is shorter than a zoom may be.
    state().setPlayhead(DURATION - 100);
    const before = state().edit.zooms.length;
    state().addZoomAtPlayhead();
    expect(state().edit.zooms).toHaveLength(before);
  });

  test("moving a zoom keeps its length and stops at its neighbours", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().applyEdit(
      (edit) => ({
        ...edit,
        zooms: [
          zoom("a", 0, 1000),
          zoom("b", 2000, 3000, "auto"),
          zoom("c", 5000, 6000),
        ],
      }),
      "Seed"
    );
    state().setZoomRange("b", "move", 4800, 5800);
    const b = () => state().edit.zooms.find((z) => z.id === "b");
    expect([b()?.start, b()?.end]).toEqual([4000, 5000]);
    expect(b()?.origin).toBe("manual");
    expect(state().undoLabel).toBe("Move zoom");
    state().setZoomRange("b", "move", -500, 500);
    expect([b()?.start, b()?.end]).toEqual([1000, 2000]);
  });

  test("resizing keeps the minimum length and the other edge", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().applyEdit(
      (edit) => ({
        ...edit,
        zooms: [zoom("a", 1000, 3000), zoom("b", 4000, 5000)],
      }),
      "Seed"
    );
    const a = () => state().edit.zooms.find((z) => z.id === "a");
    state().setZoomRange("a", "start", 2900, 0);
    expect([a()?.start, a()?.end]).toEqual([3000 - MIN_ZOOM_SEGMENT_MS, 3000]);
    state().setZoomRange("a", "end", 0, 99_999);
    expect([a()?.start, a()?.end]).toEqual([3000 - MIN_ZOOM_SEGMENT_MS, 4000]);
    state().setZoomRange("a", "end", 0, 0);
    expect(a()?.end).toBe(3000);
    expect(state().undoLabel).toBe("Resize zoom");
    const before = state().edit;
    state().setZoomRange("missing", "move", 0, 1);
    expect(state().edit).toBe(before);
  });

  test("regenerating replaces automatic zooms and keeps the user's", () => {
    const { store } = setup({
      cursorTrack: {
        schemaVersion: 1,
        moves: [[0, 0.5, 0.5]],
        clicks: [
          [1000, 0.5, 0.5, "left", 1],
          [1100, 0.5, 0.5, "left", 0],
          [7000, 0.4, 0.4, "left", 1],
          [7100, 0.4, 0.4, "left", 0],
        ],
      },
    });
    const state = () => store.getState();
    state().applyEdit(
      (edit) => ({
        ...edit,
        zooms: [zoom("old-auto", 8000, 9500, "auto"), zoom("mine", 0, 2000)],
      }),
      "Seed"
    );
    state().regenerateAutoZooms();
    const zooms = state().edit.zooms;
    expect(zooms.find((z) => z.id === "mine")).toBeDefined();
    expect(zooms.find((z) => z.id === "old-auto")).toBeUndefined();
    // The click at 1000 ms overlaps the manual zoom and is dropped; the one
    // at 7000 ms becomes a zoom from 500 ms before to 1800 ms after it.
    const autos = zooms.filter((z) => z.origin === "auto");
    expect(autos.map((z) => [z.start, z.end])).toEqual([[6500, 8800]]);
    expect(state().undoLabel).toBe("Generate zooms");
  });

  test("deleting the selected zoom", () => {
    const { store } = setup();
    const state = () => store.getState();
    state().applyEdit(
      (edit) => ({ ...edit, zooms: [zoom("z1", 1000, 3000)] }),
      "Seed"
    );
    state().select({ kind: "zoom", id: "z1" });
    state().removeSelection();
    expect(state().edit.zooms).toEqual([]);
    expect(state().selection).toBeNull();
    state().removeSelection();
    expect(state().undoLabel).toBe("Delete zoom");
  });
});

describe("saving", () => {
  test("an edit autosaves after the delay with the current edit and name", async () => {
    const { store, saves } = setup();
    const state = () => store.getState();
    state().updateFrame({ padding: 0.2 });
    state().rename("Renamed");
    advance(AUTOSAVE_DELAY_MS - 1);
    expect(saves).toHaveLength(0);
    advance(1);
    await settle();
    expect(saves).toHaveLength(1);
    expect(saves[0].dir).toBe("/rec/p1");
    expect(saves[0].project.edit.frame.padding).toBe(0.2);
    expect(saves[0].project.name).toBe("Renamed");
    expect(state().saveState).toBe("saved");
    expect(state().dirty).toBe(false);
    expect(state().project.updatedAt).toBe("2026-11-30T00:00:01.000Z");
  });

  test("each new edit pushes the autosave back", async () => {
    const { store, saves } = setup();
    const state = () => store.getState();
    state().updateFrame({ padding: 0.1 });
    advance(AUTOSAVE_DELAY_MS - 100);
    state().updateFrame({ padding: 0.2 });
    advance(AUTOSAVE_DELAY_MS - 100);
    await settle();
    expect(saves).toHaveLength(0);
    advance(100);
    await settle();
    expect(saves).toHaveLength(1);
    expect(saves[0].project.edit.frame.padding).toBe(0.2);
  });

  test("an edit made while saving stays dirty and is saved after", async () => {
    let gate = deferred();
    const { store, saves } = setup({ gate: () => gate.promise });
    const state = () => store.getState();
    state().updateFrame({ padding: 0.1 });
    const first = state().save();
    await settle();
    expect(state().saveState).toBe("saving");
    state().updateFrame({ padding: 0.25 });
    const second = state().save();
    const firstGate = gate;
    gate = deferred();
    firstGate.resolve();
    await settle();
    // The first write finished but held the older edit: a second write runs.
    expect(saves).toHaveLength(2);
    expect(state().dirty).toBe(true);
    gate.resolve();
    await Promise.all([first, second]);
    expect(saves[1].project.edit.frame.padding).toBe(0.25);
    expect(state().dirty).toBe(false);
    expect(state().saveState).toBe("saved");
  });

  test("many saves during one write coalesce into one follow-up write", async () => {
    let gate = deferred();
    const { store, saves } = setup({ gate: () => gate.promise });
    const state = () => store.getState();
    state().updateFrame({ padding: 0.1 });
    const calls = [state().save()];
    await settle();
    calls.push(state().save(), state().save(), state().save());
    const firstGate = gate;
    gate = deferred();
    gate.resolve();
    firstGate.resolve();
    await Promise.all(calls);
    expect(saves).toHaveLength(2);
  });

  test("a failed save reports the error and keeps the changes dirty", async () => {
    const gate = deferred();
    const { store } = setup({ gate: () => gate.promise });
    const state = () => store.getState();
    state().updateFrame({ padding: 0.1 });
    const saving = state().save();
    gate.reject(new Error("disk full"));
    await saving;
    expect(state().saveState).toBe("error");
    expect(state().saveError).toBe("disk full");
    expect(state().dirty).toBe(true);
  });

  test("dispose writes pending changes at once and leaves no timer behind", async () => {
    const { store, saves } = setup();
    store.getState().updateFrame({ padding: 0.3 });
    expect(timers).toHaveLength(1);
    await store.getState().dispose();
    expect(saves).toHaveLength(1);
    expect(saves[0].project.edit.frame.padding).toBe(0.3);
    expect(timers).toHaveLength(0);
    await store.getState().dispose();
    expect(saves).toHaveLength(1);
  });

  test("dispose of an unchanged project writes nothing", async () => {
    const { store, saves } = setup();
    await store.getState().dispose();
    expect(saves).toHaveLength(0);
  });
});
