import { describe, expect, test } from "bun:test";
import { outputDuration } from "@/studio/lib/timeline";
import {
  AUTOSAVE_DELAY_MS,
  DEFAULT_PX_PER_SECOND,
  MAX_PX_PER_SECOND,
  MIN_PX_PER_SECOND,
} from "@/studio/stores/video-editor-store";
import {
  advance,
  DURATION,
  installManualClock,
  makeProject,
  setup,
} from "./video-editor-store-fixtures";

installManualClock();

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
