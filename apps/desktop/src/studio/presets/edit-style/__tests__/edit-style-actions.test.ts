import { beforeEach, describe, expect, test } from "bun:test";
import {
  LENGTH_MS,
  projectOf,
  talk,
  videoOf,
} from "@/studio/presets/edit-style/__tests__/samples";
import { buildEditStyle } from "@/studio/presets/edit-style/build";
import { titlesOf } from "@/studio/presets/edit-style/titles";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { NoSpeechTrackError } = await import("@/studio/ai/actions");
const { createVideoEditorStore } = await import(
  "@/studio/stores/video-editor-store"
);
const { useEditStylesStore } = await import(
  "@/studio/presets/edit-style/edit-style-store"
);
const { APPLY_STYLE_LABEL, applyEditStyleToEditor, checkEditorStyle } =
  await import("@/studio/presets/edit-style/edit-style-actions");

type AiContext = import("@/studio/ai/actions").AiContext;
type PcmAudio = import("@/studio/ai/audio-source").PcmAudio;

const FRAME_MS = 32;
const SAMPLE_RATE = 16_000;
const SPEECH = 0.95;
const QUIET = 0.02;

const style = buildEditStyle("liked", [videoOf("a"), videoOf("b")]);

/** The pauses of `talk` as the speech detector would hear them. */
const probabilities = (): Float32Array => {
  const { silences } = talk();
  return Float32Array.from(
    { length: Math.floor(LENGTH_MS / FRAME_MS) },
    (_, index) => {
      const at = index * FRAME_MS;
      return silences.some(({ start, end }) => at >= start && at < end)
        ? QUIET
        : SPEECH;
    }
  );
};

const unused = () => Promise.reject(new Error("not used here"));

const setup = (hasSound = true) => {
  const project = projectOf("How we ship");
  project.transcripts = [
    {
      source: "microphone",
      language: "en",
      model: { engine: "fake", name: "Fake", version: "1" },
      createdAt: "2027-01-02T00:00:00Z",
      words: talk().words,
    },
  ];
  project.sources = {
    ...project.sources,
    microphone: { path: "mic.wav", durationMs: LENGTH_MS, offsetMs: 0 },
  };
  const editor = createVideoEditorStore({
    projectDir: "/rec/first",
    project,
    cursorTrack: null,
    media: {
      display: "display",
      camera: null,
      microphone: "mic",
      systemAudio: null,
    },
    saveFn: (_dir, saved) => Promise.resolve(saved),
    autosaveDelayMs: 60_000,
  });
  const audio: PcmAudio = {
    samples: new Float32Array((LENGTH_MS / 1000) * SAMPLE_RATE),
    sampleRate: SAMPLE_RATE,
    offsetMs: 0,
  };
  let listened = 0;
  const ai: AiContext = {
    engines: {
      vad: {
        id: "fake-vad",
        analyse: () => {
          listened += 1;
          return Promise.resolve({
            frameMs: FRAME_MS,
            probabilities: probabilities(),
          });
        },
      },
      transcription: { id: "none", transcribe: unused },
      fillers: { id: "none", detect: unused },
    },
    loadAudio: () =>
      hasSound
        ? Promise.resolve(audio)
        : Promise.reject(new NoSpeechTrackError()),
  };
  return { editor, ai, listened: () => listened };
};

beforeEach(() => {
  fake.reset();
  fake.dirs.add("/rec/first");
});

describe("applying a style to the open video", () => {
  test("is one undo step, and every number matches", async () => {
    const { editor, ai, listened } = setup();
    const before = editor.getState().edit;
    const checks = await applyEditStyleToEditor(editor, style, undefined, ai);
    expect(checks.filter(({ matches }) => !matches)).toEqual([]);
    expect(editor.getState().undoLabel).toBe(APPLY_STYLE_LABEL);
    expect(titlesOf(editor.getState().edit).length).toBe(1);

    expect(await checkEditorStyle(editor, style, ai)).toEqual(checks);
    expect(listened()).toBe(1);

    editor.getState().undo();
    expect(editor.getState().edit).toEqual(before);
    expect(editor.getState().canUndo).toBe(false);
  });

  test("with only the captions, it does not listen to the sound", async () => {
    const { editor, ai, listened } = setup();
    const { clips } = editor.getState().edit;
    await applyEditStyleToEditor(editor, style, ["captions"], ai);
    expect(listened()).toBe(0);
    expect(editor.getState().edit.clips).toEqual(clips);
    expect(editor.getState().edit.captions.enabled).toBe(true);
  });

  test("a locked video track says so, and nothing changes", async () => {
    const { editor, ai } = setup();
    editor.getState().setLaneFlags("main", { locked: true }, "Lock Video");
    const before = editor.getState().edit;
    await expect(
      applyEditStyleToEditor(editor, style, undefined, ai)
    ).rejects.toThrow("The video track is locked");
    expect(editor.getState().edit).toBe(before);
    await applyEditStyleToEditor(editor, style, ["captions", "layout"], ai);
    expect(editor.getState().edit.frame.aspect).toBe("9:16");
  });

  test("works on a recording without sound", async () => {
    const { editor, ai } = setup(false);
    await applyEditStyleToEditor(editor, style, undefined, ai);
    expect(editor.getState().edit.zooms.length).toBeGreaterThan(0);
  });
});

test("saved styles are there after a restart", async () => {
  const store = useEditStylesStore;
  await store.getState().load();
  await store.getState().add("Quick cuts", style);
  fake.restart();
  store.setState({ presets: [], loaded: false, lock: null });
  await store.getState().load();
  const [saved] = store.getState().presets;
  expect(saved.name).toBe("Quick cuts");
  expect(saved.value).toEqual(style);
});
