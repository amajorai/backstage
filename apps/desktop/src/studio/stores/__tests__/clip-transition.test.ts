import { describe, expect, test } from "bun:test";
import { transitionRoom } from "@/studio/lib/editing/main-track";
import { createVideoEditorStore } from "@/studio/stores/video-editor-store";
import {
  type Clip,
  createDefaultEdit,
  MAX_TRANSITION_MS,
  type RecordingProject,
  STUDIO_PROJECT_SCHEMA_VERSION,
} from "@/studio/types";

const DURATION = 10_000;

const twoClips = (): Clip[] => [
  { id: "c1", sourceStart: 0, sourceEnd: 4000, speed: 1 },
  { id: "c2", sourceStart: 4000, sourceEnd: DURATION, speed: 1 },
];

const makeProject = (): RecordingProject => {
  const edit = createDefaultEdit(DURATION);
  edit.clips = twoClips();
  return {
    schemaVersion: STUDIO_PROJECT_SCHEMA_VERSION,
    id: "p1",
    name: "Demo",
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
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

const setup = (project = makeProject()) =>
  createVideoEditorStore({
    projectDir: "/rec/p1",
    project,
    cursorTrack: null,
    media: {
      display: "asset://display.mp4",
      camera: null,
      microphone: null,
      systemAudio: null,
    },
    saveFn: async (_dir, project) => project,
  });

describe("the transition into a clip", () => {
  test("is one undo step, and undo takes it away", async () => {
    const store = setup();
    const state = () => store.getState();
    state().setClipTransition("c2", { type: "crossfade", durationMs: 500 });
    expect(state().edit.clips[1].transitionIn).toEqual({
      type: "crossfade",
      durationMs: 500,
    });
    expect(state().undoLabel).toBe("Change transition");
    expect(state().dirty).toBe(true);
    state().undo();
    expect(state().edit.clips[1].transitionIn).toBeUndefined();
    await state().dispose();
  });

  test("null removes it, and the first clip takes none", async () => {
    const store = setup();
    const state = () => store.getState();
    state().setClipTransition("c2", { type: "zoom", durationMs: 800 });
    state().setClipTransition("c2", null);
    expect(state().edit.clips[1].transitionIn).toBeUndefined();
    state().setClipTransition("c1", { type: "crossfade", durationMs: 500 });
    expect(state().edit.clips[0].transitionIn).toBeUndefined();
    await state().dispose();
  });

  test("a length past the room is shortened to fit", async () => {
    const store = setup();
    const state = () => store.getState();
    state().setClipTransition("c2", { type: "dip-black", durationMs: 9000 });
    expect(state().edit.clips[1].transitionIn?.durationMs).toBe(
      transitionRoom(state().edit.clips, 1)
    );
    await state().dispose();
  });
});

describe("transitions after the clips change", () => {
  /** Two clips with a 2 second transition between them. */
  const setupWithTransition = () => {
    const store = setup();
    store
      .getState()
      .setClipTransition("c2", { type: "crossfade", durationMs: 2000 });
    return store;
  };
  const transitionMs = (store: ReturnType<typeof setup>, index = 1) =>
    store.getState().edit.clips[index].transitionIn?.durationMs;

  test("a trim shortens a transition that no longer fits, in one undo step", async () => {
    const store = setupWithTransition();
    store.getState().trimClipEnd("c1", 1200);
    expect(transitionMs(store)).toBe(1200);
    store.getState().undo();
    expect(transitionMs(store)).toBe(2000);
    store.getState().trimClipStart("c2", DURATION - 900);
    expect(transitionMs(store)).toBe(900);
    await store.getState().dispose();
  });

  test("a trim drag that goes back brings the old length back", async () => {
    const store = setupWithTransition();
    store.getState().begin();
    store.getState().trimClipEnd("c1", 1500);
    store.getState().trimClipEnd("c1", 700);
    expect(transitionMs(store)).toBe(700);
    store.getState().trimClipEnd("c1", 1800);
    expect(transitionMs(store)).toBe(1800);
    store.getState().trimClipEnd("c1", 4000);
    store.getState().end("Trim clip");
    expect(transitionMs(store)).toBe(2000);
    await store.getState().dispose();
  });

  test("a transition with no room left in a drag comes back too", async () => {
    const store = setupWithTransition();
    store.getState().begin();
    store.getState().trimClipEnd("c1", 60);
    expect(transitionMs(store)).toBeUndefined();
    store.getState().trimClipEnd("c1", 3500);
    store.getState().end("Trim clip");
    expect(store.getState().edit.clips[1].transitionIn).toEqual({
      type: "crossfade",
      durationMs: 2000,
    });
    await store.getState().dispose();
  });

  test("a faster clip shortens the transition", async () => {
    const store = setupWithTransition();
    store.getState().setClipSpeed("c1", 4);
    expect(transitionMs(store)).toBe(1000);
    store.getState().setClipSpeed("c1", 1);
    expect(transitionMs(store)).toBe(2000);
    await store.getState().dispose();
  });

  test("a delete takes the transition of the new first clip away", async () => {
    const store = setupWithTransition();
    store.getState().removeClip("c1");
    expect(transitionMs(store, 0)).toBeUndefined();
    store.getState().undo();
    expect(transitionMs(store)).toBe(2000);
    await store.getState().dispose();
  });

  test("a delete fits the next transition to its new neighbour", async () => {
    const project = makeProject();
    project.edit.clips = [
      { id: "c1", sourceStart: 0, sourceEnd: 800, speed: 1 },
      { id: "c2", sourceStart: 800, sourceEnd: 5000, speed: 1 },
      {
        id: "c3",
        sourceStart: 5000,
        sourceEnd: DURATION,
        speed: 1,
        transitionIn: { type: "crossfade", durationMs: 1500 },
      },
    ];
    const store = setup(project);
    store.getState().removeClip("c2");
    expect(transitionMs(store)).toBe(800);
    await store.getState().dispose();
  });
});

describe("transitionRoom", () => {
  test("none for the first clip or an index past the end", () => {
    expect(transitionRoom(twoClips(), 0)).toBe(0);
    expect(transitionRoom(twoClips(), 2)).toBe(0);
  });

  test("the shorter neighbour, capped at the longest transition", () => {
    const short: Clip[] = [
      { id: "a", sourceStart: 0, sourceEnd: 1200, speed: 1 },
      { id: "b", sourceStart: 1200, sourceEnd: 9000, speed: 1 },
    ];
    expect(transitionRoom(short, 1)).toBe(1200);
    expect(transitionRoom(twoClips(), 1)).toBe(MAX_TRANSITION_MS);
    const fast: Clip[] = [
      { id: "a", sourceStart: 0, sourceEnd: 4000, speed: 4 },
      { id: "b", sourceStart: 4000, sourceEnd: 9000, speed: 1 },
    ];
    expect(transitionRoom(fast, 1)).toBe(1000);
  });
});
