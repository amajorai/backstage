import { describe, expect, test } from "bun:test";
import { timelineDuration } from "@/studio/lib/editing/frame";
import { findItem } from "@/studio/lib/editing/tracks";
import {
  BUILT_IN_TITLES,
  DEFAULT_TITLE_LOOK,
} from "@/studio/presets/built-in-titles";
import {
  createVideoEditorStore,
  type VideoEditorStore,
} from "@/studio/stores/video-editor-store";
import {
  newTitleDuration,
  selectedTitle,
  validSelection,
} from "@/studio/stores/video-editor-tracks";
import {
  createDefaultEdit,
  DEFAULT_TITLE_DURATION_MS,
  migrateStudioProject,
  type RecordingProject,
  STUDIO_PROJECT_SCHEMA_VERSION,
  type TextItem,
} from "@/studio/types";

// Titles on the timeline and the lanes' switches, through the editor store:
// one undo step per action, refused while a lane is locked.

const DURATION = 10_000;

const makeProject = (): RecordingProject => {
  const edit = createDefaultEdit(DURATION);
  edit.clips = [
    { id: "c1", sourceStart: 0, sourceEnd: 6000, speed: 1 },
    { id: "c2", sourceStart: 6000, sourceEnd: DURATION, speed: 1 },
  ];
  return {
    schemaVersion: STUDIO_PROJECT_SCHEMA_VERSION,
    id: "p1",
    name: "Demo",
    createdAt: "2026-12-11T10:00:00.000Z",
    updatedAt: "2026-12-11T10:00:00.000Z",
    kind: "recording",
    sources: {
      display: {
        path: "display.mp4",
        width: 1920,
        height: 1080,
        fps: 30,
        durationMs: DURATION,
        offsetMs: 0,
      },
      microphone: { path: "mic.m4a", durationMs: DURATION, offsetMs: 0 },
    },
    edit,
  };
};

const setup = (project = makeProject()) => {
  const store: VideoEditorStore = createVideoEditorStore({
    projectDir: "/rec/p1",
    project,
    cursorTrack: null,
    media: {
      display: "asset://display.mp4",
      camera: null,
      microphone: "asset://mic.m4a",
      systemAudio: null,
    },
    saveFn: (_dir, saved) => Promise.resolve(saved),
    // Never fires during a test.
    autosaveDelayMs: 1_000_000_000,
  });
  const state = () => store.getState();
  return { store, state };
};

const titleAt = (
  state: ReturnType<typeof setup>["state"],
  id: string
): TextItem => {
  const item = findItem(state().edit, id)?.item;
  if (item?.type !== "text") {
    throw new Error(`no title ${id}`);
  }
  return item;
};

const selectedId = (state: ReturnType<typeof setup>["state"]): string => {
  const { selection } = state();
  if (selection?.kind !== "item") {
    throw new Error("no item selected");
  }
  return selection.id;
};

describe("titles", () => {
  test("Add title puts the headline at the playhead on an overlay lane and selects it", () => {
    const { state } = setup();
    state().setPlayhead(2500);
    state().addTitle();
    const id = selectedId(state);
    const location = findItem(state().edit, id);
    expect(location?.track.kind).toBe("overlay");
    const item = titleAt(state, id);
    expect(item.start).toBe(2500);
    expect(item.durationMs).toBe(DEFAULT_TITLE_DURATION_MS);
    expect(item.text.content).toBe(DEFAULT_TITLE_LOOK.sample);
    expect(state().undoLabel).toBe("Add title");
    // The clips are untouched.
    expect(state().edit.clips.map((clip) => clip.id)).toEqual(["c1", "c2"]);
  });

  test("a title added near the end ends with the video", () => {
    const { state } = setup();
    state().setPlayhead(DURATION - 2000);
    state().addTitle();
    expect(titleAt(state, selectedId(state)).durationMs).toBe(2000);
    expect(timelineDuration(state().edit)).toBe(DURATION);
  });

  test("newTitleDuration keeps the default length for an end card past the video", () => {
    expect(newTitleDuration(0, DURATION)).toBe(DEFAULT_TITLE_DURATION_MS);
    expect(newTitleDuration(DURATION - 1500, DURATION)).toBe(1500);
    expect(newTitleDuration(DURATION - 500, DURATION)).toBe(
      DEFAULT_TITLE_DURATION_MS
    );
    expect(newTitleDuration(DURATION, DURATION)).toBe(
      DEFAULT_TITLE_DURATION_MS
    );
  });

  test("a preset adds a title in its design, or restyles the selected one", () => {
    const { state } = setup();
    const lowerThird = BUILT_IN_TITLES[1].look;
    state().applyTitleLook(lowerThird);
    const id = selectedId(state);
    expect(titleAt(state, id).text.fontFamily).toBe(
      lowerThird.style.fontFamily
    );
    state().updateTitle(id, (item) => ({
      ...item,
      text: { ...item.text, content: "Ada Lovelace\nEngineer" },
    }));
    const endCard = BUILT_IN_TITLES[3].look;
    state().applyTitleLook(endCard);
    const restyled = titleAt(state, id);
    expect(restyled.text.content).toBe("Ada Lovelace\nEngineer");
    expect(restyled.text.backdrop).toEqual(endCard.style.backdrop);
    expect(state().undoLabel).toBe("Apply title preset");
    state().undo();
    expect(titleAt(state, id).text.backdrop ?? null).toBeNull();
  });

  test("undo removes an added title and redo brings it back", () => {
    const { state } = setup();
    state().addTitle();
    const id = selectedId(state);
    state().undo();
    expect(findItem(state().edit, id)).toBeNull();
    expect(state().edit.tracks ?? []).toHaveLength(0);
    state().redo();
    expect(titleAt(state, id).start).toBe(0);
  });

  test("move, trim, split and delete a title", () => {
    const { state } = setup();
    state().addTitle();
    const id = selectedId(state);
    state().moveTrackItem(id, 1000);
    expect(titleAt(state, id).start).toBe(1000);
    state().setTrackItemEdge(id, "end", 4000);
    expect(titleAt(state, id).durationMs).toBe(3000);
    state().setTrackItemEdge(id, "start", 1500);
    expect(titleAt(state, id).start).toBe(1500);
    expect(titleAt(state, id).durationMs).toBe(2500);
    state().setPlayhead(2500);
    state().splitAtPlayhead();
    const right = selectedId(state);
    expect(right).not.toBe(id);
    expect(titleAt(state, id).durationMs).toBe(1000);
    expect(titleAt(state, right).start).toBe(2500);
    expect(titleAt(state, right).text).toEqual(titleAt(state, id).text);
    // Splitting a title never splits the clip under it.
    expect(state().edit.clips).toHaveLength(2);
    state().removeSelection();
    expect(findItem(state().edit, right)).toBeNull();
    expect(state().selection).toBeNull();
  });

  test("a title past the last clip makes the timeline longer", () => {
    const { state } = setup();
    state().setPlayhead(DURATION);
    state().addTitle();
    expect(timelineDuration(state().edit)).toBe(
      DURATION + DEFAULT_TITLE_DURATION_MS
    );
  });

  test("a locked title lane refuses edits, a hidden one stays editable", () => {
    const { state } = setup();
    state().addTitle();
    const id = selectedId(state);
    const trackId = findItem(state().edit, id)?.track.id ?? "";
    state().setLaneFlags(trackId, { locked: true }, "Lock Titles");
    state().moveTrackItem(id, 3000);
    state().updateTitle(id, (item) => ({
      ...item,
      text: { ...item.text, content: "changed" },
    }));
    state().removeTrackItem(id);
    expect(titleAt(state, id).start).toBe(0);
    expect(titleAt(state, id).text.content).toBe(DEFAULT_TITLE_LOOK.sample);
    state().setLaneFlags(trackId, { locked: false, hidden: true }, "Hide");
    state().moveTrackItem(id, 3000);
    expect(titleAt(state, id).start).toBe(3000);
    expect(findItem(state().edit, id)?.track.hidden).toBe(true);
  });

  test("titles survive a save and a reload", () => {
    const { state } = setup();
    state().addTitle(BUILT_IN_TITLES[1].look);
    const id = selectedId(state);
    const trackId = findItem(state().edit, id)?.track.id ?? "";
    state().setLaneFlags(trackId, { hidden: true }, "Hide Titles");
    state().setLaneFlags("main", { muted: true, audioLocked: true }, "Mute");
    const saved = JSON.parse(
      JSON.stringify({ ...state().project, edit: state().edit })
    );
    const reloaded = migrateStudioProject(saved);
    expect(findItem(reloaded.edit, id)?.item).toEqual(titleAt(state, id));
    expect(findItem(reloaded.edit, id)?.track.hidden).toBe(true);
    expect(reloaded.edit.mainTrack).toEqual({ muted: true, audioLocked: true });
  });

  test("selection helpers drop a removed title and ignore other items", () => {
    const { state } = setup();
    state().addTitle();
    const id = selectedId(state);
    expect(selectedTitle(state().edit, state().selection)?.id).toBe(id);
    expect(selectedTitle(state().edit, { kind: "clip", id: "c1" })).toBeNull();
    state().removeTrackItem(id);
    expect(validSelection({ kind: "item", id }, state().edit)).toBeNull();
    expect(validSelection({ kind: "audio", id: "c1" }, state().edit)).toEqual({
      kind: "audio",
      id: "c1",
    });
    expect(
      validSelection({ kind: "audio", id: "gone" }, state().edit)
    ).toBeNull();
  });
});

describe("lane switches", () => {
  test("the video lock blocks clip edits, not the clip's sound", () => {
    const { state } = setup();
    state().setLaneFlags("main", { locked: true }, "Lock Video");
    state().setPlayhead(3000);
    state().splitAtPlayhead();
    state().removeClip("c2");
    state().setClipSpeed("c1", 2);
    expect(state().edit.clips.map((clip) => [clip.id, clip.speed])).toEqual([
      ["c1", 1],
      ["c2", 1],
    ]);
    state().updateClipAudio("c1", { volume: 0.5 });
    expect(state().edit.clips[0].volume).toBe(0.5);
  });

  test("clip sound changes keep the picture and length; the audio lock blocks them", () => {
    const { state } = setup();
    const before = state().edit.clips[1];
    state().updateClipAudio("c2", { volume: 1.5, fadeInMs: 500, muted: true });
    const after = state().edit.clips[1];
    expect(after).toEqual({
      ...before,
      volume: 1.5,
      fadeInMs: 500,
      muted: true,
    });
    expect(state().undoLabel).toBe("Change clip audio");
    state().updateClipAudio("c2", { volume: 9 });
    expect(state().edit.clips[1].volume).toBe(2);
    state().setLaneFlags("main", { audioLocked: true }, "Lock Audio");
    state().updateClipAudio("c2", { volume: 0.2 });
    expect(state().edit.clips[1].volume).toBe(2);
    state().undo();
    state().undo();
    expect(state().edit.clips[1].volume).toBe(1.5);
  });

  test("the zoom lock blocks adding, changing and removing zooms", () => {
    const { state } = setup();
    state().addZoomAtPlayhead();
    const zoomId = state().edit.zooms[0]?.id ?? "";
    expect(zoomId).not.toBe("");
    state().setLaneFlags("main", { zoomsLocked: true }, "Lock Zoom");
    state().setPlayhead(7000);
    state().addZoomAtPlayhead();
    state().removeZoom(zoomId);
    expect(state().edit.zooms.map((zoom) => zoom.id)).toEqual([zoomId]);
    state().setLaneFlags("main", { zoomsLocked: false }, "Unlock Zoom");
    state().removeZoom(zoomId);
    expect(state().edit.zooms).toHaveLength(0);
  });

  test("each switch is one undo step", () => {
    const { state } = setup();
    state().setLaneFlags("main", { hidden: true }, "Hide Video");
    expect(state().edit.mainTrack?.hidden).toBe(true);
    expect(state().undoLabel).toBe("Hide Video");
    state().undo();
    expect(state().edit.mainTrack?.hidden ?? false).toBe(false);
  });
});
