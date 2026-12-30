import { describe, expect, test } from "bun:test";
import { findItem, hasRoomAt, itemEnd } from "@/studio/lib/editing/tracks";
import { createVideoEditorStore } from "@/studio/stores/video-editor-store";
import {
  createDefaultEdit,
  type RecordingProject,
  STUDIO_PROJECT_SCHEMA_VERSION,
} from "@/studio/types";

// A title stays on the picture it was put on when the clips change.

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
    },
    edit,
  };
};

/** The editor with one title at `titleMs`. */
const setup = (titleMs: number) => {
  const store = createVideoEditorStore({
    projectDir: "/rec/p1",
    project: makeProject(),
    cursorTrack: null,
    media: {
      display: "asset://display.mp4",
      camera: null,
      microphone: null,
      systemAudio: null,
    },
    saveFn: (_dir, saved) => Promise.resolve(saved),
    // Never fires during a test.
    autosaveDelayMs: 1_000_000_000,
  });
  const state = () => store.getState();
  const addTitleAt = (ms: number): string => {
    state().setPlayhead(ms);
    state().addTitle();
    const { selection } = state();
    if (selection?.kind !== "item") {
      throw new Error("no title selected");
    }
    state().select(null);
    return selection.id;
  };
  const id = addTitleAt(titleMs);
  const startOf = (itemId = id) => findItem(state().edit, itemId)?.item.start;
  return { state, addTitleAt, id, startOf };
};

describe("titles follow the clips", () => {
  test("a trim before a title moves it along, and undo moves it back", () => {
    const { state, startOf } = setup(7000);
    state().trimClipEnd("c1", 4000);
    expect(startOf()).toBe(5000);
    state().undo();
    expect(startOf()).toBe(7000);
    state().redo();
    expect(startOf()).toBe(5000);
  });

  test("a trim after a title leaves it alone", () => {
    const { state, startOf } = setup(2000);
    state().trimClipEnd("c2", 8000);
    state().trimClipEnd("c1", 4000);
    expect(startOf()).toBe(2000);
  });

  test("trimming the start of a clip keeps the title on its moment", () => {
    const { state, startOf } = setup(2000);
    state().trimClipStart("c1", 1500);
    expect(startOf()).toBe(500);
  });

  test("a drag over a title and back puts it back where it was", () => {
    const { state, startOf } = setup(7000);
    state().begin();
    state().trimClipStart("c2", 8000);
    // Its picture is trimmed off: it waits at the start of the clip.
    expect(startOf()).toBe(6000);
    state().trimClipStart("c2", 6500);
    expect(startOf()).toBe(6500);
    state().trimClipStart("c2", 6000);
    expect(startOf()).toBe(7000);
    state().end("Trim clip");
    expect(state().undoLabel).toBe("Add title");
  });

  test("a speed change moves the titles in and after the clip", () => {
    const inside = setup(2000);
    inside.state().setClipSpeed("c1", 2);
    expect(inside.startOf()).toBe(1000);
    const after = setup(7000);
    after.state().setClipSpeed("c1", 2);
    expect(after.startOf()).toBe(4000);
  });

  test("deleting a clip moves later titles, one on it goes to what plays next", () => {
    const later = setup(7000);
    later.state().removeClip("c1");
    expect(later.startOf()).toBe(1000);
    const onIt = setup(2000);
    onIt.state().removeClip("c1");
    expect(onIt.startOf()).toBe(0);
  });

  test("a split moves nothing, deleting its first part does", () => {
    const { state, startOf } = setup(5000);
    state().setPlayhead(3000);
    state().splitAtPlayhead();
    expect(startOf()).toBe(5000);
    state().removeClip("c1");
    expect(startOf()).toBe(2000);
  });

  test("an end card stays behind the video", () => {
    const { state, startOf } = setup(DURATION);
    state().trimClipEnd("c1", 5000);
    expect(startOf()).toBe(DURATION - 1000);
  });

  test("titles never overlap after a cut between them", () => {
    const { state, addTitleAt, id, startOf } = setup(0);
    const second = addTitleAt(7000);
    state().trimClipEnd("c1", 500);
    const first = findItem(state().edit, id)?.item;
    expect(startOf()).toBe(0);
    expect(startOf(second)).toBe(first ? itemEnd(first) : -1);
  });

  test("a locked lane keeps its titles where they are", () => {
    const { state, id, startOf } = setup(7000);
    const trackId = findItem(state().edit, id)?.track.id ?? "";
    state().setLaneFlags(trackId, { locked: true }, "Lock Titles");
    state().trimClipEnd("c1", 4000);
    expect(startOf()).toBe(7000);
  });
});

describe("room for a dragged title", () => {
  test("another title on the lane takes the room, the title itself does not", () => {
    const { state, addTitleAt, id } = setup(0);
    const second = addTitleAt(6000);
    const { edit } = state();
    expect(hasRoomAt(edit, second, 5900)).toBe(true);
    expect(hasRoomAt(edit, second, 100)).toBe(false);
    expect(hasRoomAt(edit, id, 5900)).toBe(false);
    expect(hasRoomAt(edit, "gone", 0)).toBe(false);
  });
});
