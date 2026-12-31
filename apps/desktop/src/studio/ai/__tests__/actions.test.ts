import { describe, expect, test } from "bun:test";
import {
  AiBusyError,
  type AiContext,
  cancelAiJob,
  cutFillers,
  cutSilences,
  findFillers,
  findSilences,
  speechTranscript,
  subtitleFile,
  transcribe,
  updateCaptions,
  updateSilenceSettings,
} from "@/studio/ai/actions";
import { aiStoreFor } from "@/studio/ai/ai-editor-store";
import type { PcmAudio } from "@/studio/ai/audio-source";
import {
  type AiEngines,
  CancelledError,
  LicenseCheckError,
  type TranscriptionResult,
} from "@/studio/ai/engines/types";
import { cutWords } from "@/studio/ai/word-actions";
import { outputDuration } from "@/studio/lib/timeline";
import { createVideoEditorStore } from "@/studio/stores/video-editor-store";
import {
  createDefaultEdit,
  type RecordingProject,
  type StudioProject,
} from "@/studio/types";

const MIC_OFFSET_MS = 500;
const FRAME_MS = 32;

const project = (): RecordingProject => ({
  schemaVersion: 2,
  id: "p",
  name: "Demo",
  createdAt: "2026-11-29T00:00:00Z",
  updatedAt: "2026-11-29T00:00:00Z",
  kind: "recording",
  sources: {
    display: {
      path: "display.mp4",
      width: 1920,
      height: 1080,
      fps: 30,
      durationMs: 20_000,
      offsetMs: 0,
    },
    microphone: {
      path: "mic.wav",
      durationMs: 10_000,
      offsetMs: MIC_OFFSET_MS,
    },
  },
  edit: createDefaultEdit(20_000),
  transcripts: [],
});

/** Probabilities: speech 0-2 s, silence 2-5 s, speech 5-8 s, silence 8-10 s. */
const vadPattern = (): Float32Array => {
  const values: number[] = [];
  const add = (value: number, ms: number) => {
    for (let index = 0; index < Math.round(ms / FRAME_MS); index++) {
      values.push(value);
    }
  };
  add(0.95, 2016);
  add(0.02, 2976);
  add(0.95, 3008);
  add(0.02, 1984);
  return Float32Array.from(values);
};

const AUDIO: PcmAudio = {
  samples: new Float32Array(16_000 * 10),
  sampleRate: 16_000,
  offsetMs: MIC_OFFSET_MS,
};

const ASR_RESULT: TranscriptionResult = {
  words: [
    { text: "Hello", start: 0.2, end: 0.6 },
    { text: "and", start: 0.7, end: 0.9 },
    { text: "welcome", start: 1.0, end: 1.6 },
    { text: "back", start: 5.2, end: 5.6 },
  ],
  model: { engine: "fake-asr", name: "Fake", version: "1" },
  realtimeFactor: 40,
};

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

const deferred = <T>(): Deferred<T> => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const engines = (overrides: Partial<AiEngines> = {}): AiEngines => ({
  vad: {
    id: "fake-vad",
    analyse: () =>
      Promise.resolve({ frameMs: FRAME_MS, probabilities: vadPattern() }),
  },
  transcription: {
    id: "fake-asr",
    transcribe: () => Promise.resolve(structuredClone(ASR_RESULT)),
  },
  fillers: {
    id: "fake-uhm",
    detect: () =>
      Promise.resolve([
        { start: 0.62, end: 0.95 },
        { start: 3, end: 3 }, // empty: ignored
      ]),
  },
  ...overrides,
});

const setup = (overrides: Partial<AiEngines> = {}) => {
  const saved: StudioProject[] = [];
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
    saveFn: (_dir, written) => {
      saved.push(written);
      return Promise.resolve(written);
    },
    // Never fires during a test: saves happen only through save().
    autosaveDelayMs: 1_000_000_000,
  });
  const ai = aiStoreFor(editor);
  let audioLoads = 0;
  const context: AiContext = {
    engines: engines(overrides),
    loadAudio: () => {
      audioLoads += 1;
      return Promise.resolve(AUDIO);
    },
    now: () => "2026-11-29T12:00:00.000Z",
  };
  return { editor, ai, context, saved, audioLoads: () => audioLoads };
};

describe("remove silences", () => {
  test("a locked video lane is not cut and the preview stays", async () => {
    const { editor, ai, context } = setup();
    await findSilences(editor, ai, context);
    editor.getState().setLaneFlags("main", { locked: true }, "Lock Video");
    const { clips } = editor.getState().edit;
    expect(cutSilences(editor, ai)).toEqual({ count: 0, removedMs: 0 });
    expect(editor.getState().edit.clips).toEqual(clips);
    expect(ai.getState().silences).toHaveLength(2);
  });

  test("finds silences in source time (audio offset added) and cuts them in one undo step", async () => {
    const { editor, ai, context } = setup();
    const original = editor.getState().edit.clips;
    const summary = await findSilences(editor, ai, context);
    const { silences } = ai.getState();
    // Default settings: 700 ms minimum, 150 ms padding. The silence before the
    // end of the audio has no speech after it, so only its start is padded.
    expect(silences).toEqual([
      { start: MIC_OFFSET_MS + 2016 + 150, end: MIC_OFFSET_MS + 4992 - 150 },
      { start: MIC_OFFSET_MS + 8000 + 150, end: MIC_OFFSET_MS + 10_000 },
    ]);
    expect(summary.count).toBe(2);
    expect(editor.getState().edit.clips).toBe(original);

    const before = outputDuration(original);
    const cut = cutSilences(editor, ai);
    expect(cut.count).toBe(2);
    expect(outputDuration(editor.getState().edit.clips)).toBeCloseTo(
      before - cut.removedMs,
      6
    );
    expect(editor.getState().edit.clips).toHaveLength(3);
    expect(editor.getState().undoLabel).toBe("Cut 2 silences");
    expect(ai.getState().silences).toBeNull();

    editor.getState().undo();
    expect(editor.getState().edit.clips).toEqual(original);
    expect(editor.getState().canUndo).toBe(false);
  });

  test("changing a setting updates the preview without listening again", async () => {
    let runs = 0;
    const { editor, ai, context } = setup({
      vad: {
        id: "counting",
        analyse: () => {
          runs += 1;
          return Promise.resolve({
            frameMs: FRAME_MS,
            probabilities: vadPattern(),
          });
        },
      },
    });
    await findSilences(editor, ai, context);
    updateSilenceSettings(ai, { minSilenceMs: 2500 });
    expect(runs).toBe(1);
    // Only the 3 s pause is long enough now.
    expect(ai.getState().silences).toHaveLength(1);
    expect(ai.getState().silenceSettings.minSilenceMs).toBe(2500);
  });

  test("one job at a time per video", async () => {
    const gate = deferred<{ frameMs: number; probabilities: Float32Array }>();
    const { editor, ai, context } = setup({
      vad: { id: "slow", analyse: () => gate.promise },
    });
    const first = findSilences(editor, ai, context);
    await expect(findSilences(editor, ai, context)).rejects.toBeInstanceOf(
      AiBusyError
    );
    expect(ai.getState().job?.kind).toBe("silences");
    gate.resolve({ frameMs: FRAME_MS, probabilities: vadPattern() });
    await first;
    expect(ai.getState().job).toBeNull();
  });

  test("a cancel stops the job without an error message", async () => {
    const started = deferred<undefined>();
    const { editor, ai, context } = setup({
      vad: {
        id: "waits",
        analyse: (_audio, options) =>
          new Promise((_resolve, reject) => {
            options?.signal?.addEventListener("abort", () =>
              reject(new CancelledError())
            );
            started.resolve(undefined);
          }),
      },
    });
    const running = findSilences(editor, ai, context);
    await started.promise;
    cancelAiJob(ai);
    await expect(running).rejects.toBeInstanceOf(CancelledError);
    expect(ai.getState().error).toBeNull();
    expect(ai.getState().job).toBeNull();
  });
});

describe("transcription", () => {
  test("words are stored on the project in source time with the model, re-running replaces them", async () => {
    const { editor, ai, context, saved } = setup();
    const summary = await transcribe(editor, ai, context);
    expect(summary.wordCount).toBe(4);
    const transcript = speechTranscript(editor);
    expect(transcript?.source).toBe("microphone");
    expect(transcript?.model).toEqual(ASR_RESULT.model);
    expect(transcript?.createdAt).toBe("2026-11-29T12:00:00.000Z");
    expect(transcript?.words[0]).toEqual({
      text: "Hello",
      start: 200 + MIC_OFFSET_MS,
      end: 600 + MIC_OFFSET_MS,
    });
    expect(editor.getState().dirty).toBe(true);
    // Not an undo step: Ctrl+Z never throws a transcript away.
    expect(editor.getState().canUndo).toBe(false);

    await transcribe(editor, ai, context);
    expect(editor.getState().project.transcripts).toHaveLength(1);

    await editor.getState().save();
    expect(saved.at(-1)?.transcripts?.[0].words).toHaveLength(4);
  });

  test("a failed License Check shows its own message and leaves the project alone", async () => {
    const { editor, ai, context } = setup({
      transcription: {
        id: "no-license",
        transcribe: () => Promise.reject(new LicenseCheckError()),
      },
    });
    await expect(transcribe(editor, ai, context)).rejects.toBeInstanceOf(
      LicenseCheckError
    );
    expect(ai.getState().error).toMatchObject({
      kind: "transcribe",
      license: true,
    });
    expect(ai.getState().error?.message).toContain("once a month");
    expect(editor.getState().project.transcripts).toEqual([]);
    expect(ai.getState().job).toBeNull();
  });

  test("deleting selected words cuts them from the timeline in one undo step", async () => {
    const { editor, ai, context } = setup();
    await transcribe(editor, ai, context);
    const original = editor.getState().edit.clips;
    // "and welcome": 0.7 s to 1.6 s of the mic, which starts 0.5 s in.
    const result = cutWords(editor, 1, 2);
    expect(result.count).toBe(1);
    expect(editor.getState().undoLabel).toBe("Delete 2 words");
    const clips = editor.getState().edit.clips;
    expect(clips).toHaveLength(2);
    // Half of the 100 ms pause before "and" stays with "Hello".
    expect(clips[0].sourceEnd).toBe(MIC_OFFSET_MS + 650);
    // The pause after "welcome" is long: at most 120 ms of it goes.
    expect(clips[1].sourceStart).toBe(MIC_OFFSET_MS + 1600 + 120);
    editor.getState().undo();
    expect(editor.getState().edit.clips).toEqual(original);
  });

  test("no transcript means nothing to cut and no subtitle file", () => {
    const { editor } = setup();
    expect(cutWords(editor, 0, 1).count).toBe(0);
    expect(editor.getState().canUndo).toBe(false);
    expect(subtitleFile(editor, "srt")).toBeNull();
  });
});

describe("filler words", () => {
  test("marks fillers in source time and cuts them in one undo step", async () => {
    const { editor, ai, context } = setup();
    const summary = await findFillers(editor, ai, context);
    expect(ai.getState().fillers).toEqual([
      { start: 620 + MIC_OFFSET_MS, end: 950 + MIC_OFFSET_MS },
    ]);
    expect(summary.count).toBe(1);
    cutFillers(editor, ai);
    expect(editor.getState().undoLabel).toBe("Cut 1 filler word");
    expect(ai.getState().fillers).toBeNull();
  });

  test("the decoded audio is reused by the next job", async () => {
    const { editor, ai, context, audioLoads } = setup();
    await findFillers(editor, ai, context);
    expect(audioLoads()).toBe(1);
  });
});

describe("captions", () => {
  test("settings change in one undo step and are clamped", () => {
    const { editor } = setup();
    updateCaptions(editor, { enabled: true, size: 5, maxWordsPerLine: 0.2 });
    expect(editor.getState().edit.captions).toMatchObject({
      enabled: true,
      size: 0.12,
      maxWordsPerLine: 1,
    });
    expect(editor.getState().undoLabel).toBe("Change captions");
    editor.getState().undo();
    expect(editor.getState().edit.captions.enabled).toBe(false);
  });

  test("subtitles follow the edited timeline", async () => {
    const { editor, ai, context } = setup();
    await transcribe(editor, ai, context);
    updateCaptions(editor, { maxWordsPerLine: 3 });
    const srt = subtitleFile(editor, "srt");
    expect(srt).toBe(
      "1\n00:00:00,700 --> 00:00:02,500\nHello and welcome\n\n2\n00:00:05,700 --> 00:00:06,500\nback\n"
    );
    expect(
      subtitleFile(editor, "vtt")?.startsWith("WEBVTT\n\n00:00:00.700")
    ).toBe(true);
  });
});

describe("closing the video", () => {
  /** The three jobs with an engine that waits for `gate`, or for its signal. */
  const jobs = [
    {
      name: "transcribe",
      run: transcribe,
      engine: (work: Work): Partial<AiEngines> => ({
        transcription: {
          id: "slow",
          transcribe: (_audio, options) =>
            work(options?.signal).then(() => structuredClone(ASR_RESULT)),
        },
      }),
    },
    {
      name: "findSilences",
      run: findSilences,
      engine: (work: Work): Partial<AiEngines> => ({
        vad: {
          id: "slow",
          analyse: (_audio, options) =>
            work(options?.signal).then(() => ({
              frameMs: FRAME_MS,
              probabilities: vadPattern(),
            })),
        },
      }),
    },
    {
      name: "findFillers",
      run: findFillers,
      engine: (work: Work): Partial<AiEngines> => ({
        fillers: {
          id: "slow",
          detect: (_audio, options) =>
            work(options?.signal).then(() => [{ start: 0.62, end: 0.95 }]),
        },
      }),
    },
  ];
  type Work = (signal?: AbortSignal) => Promise<void>;
  const turn = () => new Promise((resolve) => setTimeout(resolve, 1));

  for (const { name, run, engine } of jobs) {
    test(`stops a running ${name}`, async () => {
      const signals: (AbortSignal | undefined)[] = [];
      const { editor, ai, context } = setup(
        engine((signal) => {
          signals.push(signal);
          return new Promise((_resolve, reject) => {
            signal?.addEventListener("abort", () =>
              reject(new CancelledError())
            );
          });
        })
      );
      const job = run(editor, ai, context).catch((error: unknown) => error);
      await turn();
      expect(ai.getState().job).not.toBeNull();
      await editor.getState().dispose();
      expect(signals[0]?.aborted).toBe(true);
      expect(await job).toBeInstanceOf(CancelledError);
      expect(ai.getState().job).toBeNull();
      expect(ai.getState().error).toBeNull();
    });

    test(`${name} uses nothing of an engine that goes on`, async () => {
      const gate = deferred<void>();
      const { editor, ai, context, saved } = setup(engine(() => gate.promise));
      const job = run(editor, ai, context).catch((error: unknown) => error);
      await turn();
      await editor.getState().dispose();
      gate.resolve();
      expect(await job).toBeInstanceOf(CancelledError);
      expect(editor.getState().project.transcripts).toEqual([]);
      expect(ai.getState().silences).toBeNull();
      expect(ai.getState().fillers).toBeNull();
      expect(editor.getState().dirty).toBe(false);
      expect(saved).toHaveLength(0);
    });
  }

  test("a transcription of a closed video cannot write over a newer edit", async () => {
    const gate = deferred<TranscriptionResult>();
    const { editor, ai, context, saved } = setup({
      transcription: { id: "slow", transcribe: () => gate.promise },
    });
    const job = transcribe(editor, ai, context).catch(() => undefined);
    await turn();
    // The tab closes; a new editor of the project would now own the file.
    await editor.getState().dispose();
    gate.resolve(structuredClone(ASR_RESULT));
    await job;
    await editor.getState().save();
    await editor.getState().dispose();
    expect(saved).toHaveLength(0);
  });

  test("no job starts on a closed video", async () => {
    const { editor, ai, context, audioLoads } = setup();
    await editor.getState().dispose();
    expect(
      await transcribe(editor, ai, context).catch((error: unknown) => error)
    ).toBeInstanceOf(CancelledError);
    expect(audioLoads()).toBe(0);
    expect(ai.getState().job).toBeNull();
  });
});
