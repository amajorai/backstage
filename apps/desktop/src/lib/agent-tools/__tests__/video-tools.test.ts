import { describe, expect, test } from "bun:test";
import {
  type ActiveVideo,
  createVideoHandlers,
  MAX_TRANSCRIPT_CHARS,
  type VideoToolHost,
} from "@/lib/agent-tools/video";
import type { AiContext } from "@/studio/ai/actions";
import type { PcmAudio } from "@/studio/ai/audio-source";
import { outputDuration } from "@/studio/lib/timeline";
import { createVideoEditorStore } from "@/studio/stores/video-editor-store";
import { createDefaultEdit, type RecordingProject } from "@/studio/types";

const FRAME_MS = 32;

const project = (): RecordingProject => ({
  schemaVersion: 2,
  id: "rec-1",
  name: "Demo",
  createdAt: "2026-11-29T00:00:00Z",
  updatedAt: "2026-11-29T00:00:00Z",
  kind: "recording",
  sources: {
    display: {
      path: "display.mp4",
      width: 1280,
      height: 720,
      fps: 30,
      durationMs: 10_000,
      offsetMs: 0,
    },
    microphone: { path: "mic.wav", durationMs: 10_000, offsetMs: 0 },
  },
  edit: createDefaultEdit(10_000),
  transcripts: [],
});

/** Speech 0-3 s, silence 3-6 s, speech 6-10 s. */
const probabilities = (): Float32Array => {
  const values: number[] = [];
  const add = (value: number, ms: number) => {
    for (let index = 0; index < Math.round(ms / FRAME_MS); index++) {
      values.push(value);
    }
  };
  add(0.9, 3008);
  add(0.05, 2976);
  add(0.9, 4000);
  return Float32Array.from(values);
};

const AUDIO: PcmAudio = {
  samples: new Float32Array(16_000 * 10),
  sampleRate: 16_000,
  offsetMs: 0,
};

const longText = "word ".repeat(MAX_TRANSCRIPT_CHARS);

const fakeContext = (manyWords = false): AiContext => ({
  engines: {
    vad: {
      id: "fake",
      analyse: () =>
        Promise.resolve({ frameMs: FRAME_MS, probabilities: probabilities() }),
    },
    transcription: {
      id: "fake",
      transcribe: () =>
        Promise.resolve({
          words: manyWords
            ? longText
                .trim()
                .split(" ")
                .map((text, index) => ({
                  text,
                  start: index * 0.0004,
                  end: index * 0.0004 + 0.0003,
                }))
            : [
                { text: "Hello", start: 0.1, end: 0.5 },
                { text: "world", start: 0.6, end: 1.0 },
              ],
          model: { engine: "fake", name: "Fake", version: "1" },
        }),
    },
    fillers: {
      id: "fake",
      detect: () => Promise.resolve([{ start: 7, end: 7.4 }]),
    },
  },
  loadAudio: () => Promise.resolve(AUDIO),
  now: () => "2026-11-29T00:00:00Z",
});

const setup = (options: { open?: boolean; manyWords?: boolean } = {}) => {
  const editor = createVideoEditorStore({
    projectDir: "/demo",
    project: project(),
    cursorTrack: null,
    media: {
      display: "asset://display.mp4",
      camera: null,
      microphone: "asset://mic.wav",
      systemAudio: null,
    },
    saveFn: (_dir, written) => Promise.resolve(written),
    autosaveDelayMs: 1_000_000_000,
  });
  const active: ActiveVideo = { projectId: "rec-1", editor };
  const host: VideoToolHost = {
    activeVideo: () => (options.open === false ? null : active),
    context: fakeContext(options.manyWords),
  };
  return { editor, handlers: createVideoHandlers(host) };
};

const structured = (outcome: unknown): Record<string, unknown> =>
  (outcome as { structuredContent: Record<string, unknown> }).structuredContent;

describe("video tools", () => {
  test("without an open recording every tool fails with a plain reason", async () => {
    const { handlers } = setup({ open: false });
    for (const name of Object.keys(handlers)) {
      const outcome = await handlers[name]({});
      expect(outcome.isError).toBe(true);
      expect(outcome.content[0]).toMatchObject({ type: "text" });
    }
  });

  test("a projectId that is not the active tab is refused and nothing changes", async () => {
    const { editor, handlers } = setup();
    const outcome = await handlers.backstage_remove_silences({
      projectId: "someone-else",
    });
    expect(outcome.isError).toBe(true);
    expect(editor.getState().canUndo).toBe(false);
  });

  test("remove_silences cuts the pause as one undo step, preview only marks it", async () => {
    const preview = setup();
    const previewed = await preview.handlers.backstage_remove_silences({
      preview: true,
    });
    expect(structured(previewed)).toMatchObject({ found: 1, cut: 0 });
    expect(preview.editor.getState().canUndo).toBe(false);

    const { editor, handlers } = setup();
    const before = outputDuration(editor.getState().edit.clips);
    const outcome = await handlers.backstage_remove_silences({ paddingMs: 0 });
    expect(structured(outcome)).toMatchObject({ found: 1, cut: 1 });
    const after = outputDuration(editor.getState().edit.clips);
    expect(before - after).toBeCloseTo(2976, 6);
    expect(structured(outcome).savedSeconds).toBe(2.98);
    editor.getState().undo();
    expect(editor.getState().canUndo).toBe(false);
  });

  test("transcribe returns the text, shortened for long transcripts", async () => {
    const short = setup();
    const outcome = await short.handlers.backstage_transcribe_recording({});
    expect(structured(outcome)).toMatchObject({
      wordCount: 2,
      text: "Hello world",
      truncated: false,
    });
    const hidden = await short.handlers.backstage_transcribe_recording({
      includeText: false,
    });
    expect(structured(hidden).text).toBeUndefined();

    const long = setup({ manyWords: true });
    const longOutcome = await long.handlers.backstage_transcribe_recording({});
    expect((structured(longOutcome).text as string).length).toBe(
      MAX_TRANSCRIPT_CHARS
    );
    expect(structured(longOutcome).truncated).toBe(true);
  });

  test("add_captions needs a transcript, then switches captions on", async () => {
    const { editor, handlers } = setup();
    const refused = await handlers.backstage_add_captions({});
    expect(refused.isError).toBe(true);
    await handlers.backstage_transcribe_recording({ includeText: false });
    const outcome = await handlers.backstage_add_captions({
      position: "top",
      maxWordsPerLine: 3,
    });
    expect(outcome.isError).toBe(false);
    expect(editor.getState().edit.captions).toMatchObject({
      enabled: true,
      position: "top",
      maxWordsPerLine: 3,
    });
    expect(editor.getState().undoLabel).toBe("Captions on");
  });

  test("add_captions sets the caption look and skips bad values", async () => {
    const { editor, handlers } = setup();
    await handlers.backstage_transcribe_recording({ includeText: false });
    const outcome = await handlers.backstage_add_captions({
      reveal: "build",
      entrance: "pop",
      highlight: "sideways",
      highlightColor: "#22C55E",
      textColor: "red",
      font: "montserrat",
      weight: 950,
      uppercase: true,
    });
    expect(outcome.isError).toBe(false);
    const captions = editor.getState().edit.captions;
    expect(captions).toMatchObject({
      enabled: true,
      reveal: "build",
      entrance: "pop",
      highlightColor: "#22c55e",
      font: "montserrat",
      weight: 900,
      uppercase: true,
    });
    expect(captions.highlight).toBe("none");
    expect(captions.textColor).toBe("#ffffff");
  });

  test("remove_filler_words cuts what Uhm found", async () => {
    const { editor, handlers } = setup();
    const outcome = await handlers.backstage_remove_filler_words({});
    expect(structured(outcome)).toMatchObject({ found: 1, cut: 1 });
    expect(editor.getState().undoLabel).toBe("Cut 1 filler word");
  });
});
