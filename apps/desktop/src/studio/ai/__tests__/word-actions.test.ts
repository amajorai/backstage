import { describe, expect, test } from "bun:test";
import { subtitleFile } from "@/studio/ai/actions";
import {
  correctWord,
  cutWords,
  editedWords,
  keepOnlyWords,
  restoreWords,
} from "@/studio/ai/word-actions";
import { keptWordFlags } from "@/studio/ai/word-timing";
import { outputDuration } from "@/studio/lib/timeline";
import { createVideoEditorStore } from "@/studio/stores/video-editor-store";
import {
  createDefaultEdit,
  type RecordingProject,
  type TranscriptWord,
} from "@/studio/types";

const DURATION_MS = 20_000;

const word = (text: string, start: number, end: number): TranscriptWord => ({
  text,
  start,
  end,
});

/** Source time. "back" comes after a long pause. */
const WORDS: TranscriptWord[] = [
  word("Hello", 700, 1100),
  word("and", 1200, 1400),
  word("welcome", 1500, 2100),
  word("back", 5700, 6100),
];

const project = (words: TranscriptWord[] = WORDS): RecordingProject => ({
  schemaVersion: 2,
  id: "p",
  name: "Demo",
  createdAt: "2026-12-09T00:00:00Z",
  updatedAt: "2026-12-09T00:00:00Z",
  kind: "recording",
  sources: {
    display: {
      path: "display.mp4",
      width: 1920,
      height: 1080,
      fps: 30,
      durationMs: DURATION_MS,
      offsetMs: 0,
    },
    microphone: { path: "mic.wav", durationMs: DURATION_MS, offsetMs: 0 },
  },
  edit: createDefaultEdit(DURATION_MS),
  transcripts: [
    {
      source: "microphone",
      model: { engine: "fake-asr", name: "Fake", version: "1" },
      createdAt: "2026-12-09T00:00:00Z",
      words,
    },
  ],
});

const setup = (words?: TranscriptWord[]) =>
  createVideoEditorStore({
    projectDir: "/demo",
    project: project(words),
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

const kept = (editor: ReturnType<typeof setup>) =>
  keptWordFlags(WORDS, editor.getState().edit.clips);

describe("restore cut words", () => {
  test("cut words come back from the transcript as one clip again", () => {
    const editor = setup();
    const original = editor.getState().edit.clips;
    cutWords(editor, 1, 2);
    expect(kept(editor)).toEqual([true, false, false, true]);

    const summary = restoreWords(editor, 2, 1);
    expect(summary.count).toBe(1);
    expect(summary.addedMs).toBe(2220 - 1150);
    expect(editor.getState().undoLabel).toBe("Restore 2 words");
    expect(editor.getState().edit.clips).toEqual(original);
    expect(kept(editor)).toEqual([true, true, true, true]);
  });

  test("restore is one undo step, and undo of the cut works the same", () => {
    const editor = setup();
    const original = editor.getState().edit.clips;
    cutWords(editor, 1, 2);
    const afterCut = editor.getState().edit.clips;
    restoreWords(editor, 1, 2);
    editor.getState().undo();
    expect(editor.getState().edit.clips).toEqual(afterCut);
    editor.getState().undo();
    expect(editor.getState().edit.clips).toEqual(original);
  });

  test("one word of a cut comes back on its own, with no neighbour's sound", () => {
    const editor = setup();
    cutWords(editor, 1, 2);
    restoreWords(editor, 2, 2);
    expect(kept(editor)).toEqual([true, false, true, true]);
    expect(
      editor.getState().edit.clips.map((clip) => clip.sourceStart)
    ).toEqual([0, 1450]);
  });

  test("words that are in the video change nothing", () => {
    const editor = setup();
    expect(restoreWords(editor, 0, 3)).toEqual({ count: 0, addedMs: 0 });
    expect(editor.getState().canUndo).toBe(false);
  });
});

describe("titles and the lock of the video lane", () => {
  test("a title stays on its word through a cut and a restore", () => {
    const editor = setup();
    const titleStart = () =>
      editor.getState().edit.tracks?.[0]?.items[0]?.start;
    editor.getState().setPlayhead(5700);
    editor.getState().addTitle();
    cutWords(editor, 1, 2);
    // 1150 to 2220 is cut, so "back" is heard 1070 ms earlier.
    expect(titleStart()).toBe(5700 - 1070);
    restoreWords(editor, 1, 2);
    expect(titleStart()).toBe(5700);
  });

  test("a locked video lane is not cut and nothing comes back", () => {
    const editor = setup();
    const lock = (locked: boolean) =>
      editor.getState().setLaneFlags("main", { locked }, "Lock Video");
    lock(true);
    const original = editor.getState().edit.clips;
    expect(cutWords(editor, 1, 2)).toEqual({ count: 0, removedMs: 0 });
    expect(keepOnlyWords(editor, 1, 2)).toEqual({ count: 0, removedMs: 0 });
    expect(editor.getState().edit.clips).toEqual(original);
    lock(false);
    cutWords(editor, 1, 2);
    lock(true);
    const cut = editor.getState().edit.clips;
    expect(restoreWords(editor, 1, 2)).toEqual({ count: 0, addedMs: 0 });
    expect(editor.getState().edit.clips).toEqual(cut);
  });
});

describe("keep only the selection", () => {
  test("cuts everything of the recording before and after the words", () => {
    const editor = setup();
    const summary = keepOnlyWords(editor, 1, 2);
    expect(summary.count).toBe(2);
    expect(editor.getState().undoLabel).toBe("Keep 2 words");
    const { clips } = editor.getState().edit;
    expect(
      clips.map(({ sourceStart, sourceEnd }) => [sourceStart, sourceEnd])
    ).toEqual([[1150, 2220]]);
    expect(outputDuration(clips)).toBe(1070);
    expect(kept(editor)).toEqual([false, true, true, false]);
    editor.getState().undo();
    expect(outputDuration(editor.getState().edit.clips)).toBe(DURATION_MS);
  });

  test("keeping only words that are all cut does nothing", () => {
    const editor = setup();
    cutWords(editor, 1, 2);
    expect(keepOnlyWords(editor, 1, 2).count).toBe(0);
    expect(editor.getState().undoLabel).toBe("Delete 2 words");
  });
});

describe("correct a word", () => {
  test("the corrected word shows in the transcript and the captions", () => {
    const editor = setup();
    expect(correctWord(editor, 2, " Welcome! ")).toBe(true);
    expect(editor.getState().undoLabel).toBe("Correct word");
    expect(editedWords(editor)?.map((item) => item.text)).toEqual([
      "Hello",
      "and",
      "Welcome!",
      "back",
    ]);
    const srt = subtitleFile(editor, "srt") ?? "";
    expect(srt).toContain("Welcome!");
    expect(srt).not.toContain("welcome");
    // What the model heard is kept: the transcript itself is unchanged.
    expect(editor.getState().project.transcripts?.[0]?.words[2]?.text).toBe(
      "welcome"
    );
  });

  test("the same text changes nothing, the heard text clears the fix, undo brings it back", () => {
    const editor = setup();
    correctWord(editor, 2, "Welcome");
    expect(correctWord(editor, 2, "Welcome")).toBe(false);
    expect(correctWord(editor, 2, "welcome")).toBe(true);
    expect(editor.getState().edit.captions.wordFixes).toBeUndefined();
    editor.getState().undo();
    expect(editor.getState().edit.captions.wordFixes).toEqual({
      "1500:2100": "Welcome",
    });
    expect(correctWord(editor, 9, "x")).toBe(false);
  });

  test("cut words never reach the captions, and times follow the cut", () => {
    const editor = setup();
    correctWord(editor, 1, "AND");
    cutWords(editor, 1, 2);
    const vtt = subtitleFile(editor, "vtt") ?? "";
    expect(vtt).not.toContain("AND");
    expect(vtt).not.toContain("welcome");
    expect(vtt).toContain("Hello");
    // "back" was at 5.7 s of the recording; 1.07 s before it was cut.
    expect(vtt).toContain("00:00:04.630");
  });
});
