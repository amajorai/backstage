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

const setup = () =>
  createVideoEditorStore({
    projectDir: "/rec/p1",
    project: makeProject(),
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
