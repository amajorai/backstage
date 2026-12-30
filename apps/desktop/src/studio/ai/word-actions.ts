// Editing the video through its transcript: cut the selected words, keep
// only them, bring cut words back, and correct what a word says. Each is
// one undo step through the editor's edit path (`applyEdit`). Framework
// free: the transcript panel calls these and the tests call them directly.

import {
  cutSourceRanges,
  isVideoLocked,
  plural,
  type SilenceSummary,
  speechTranscript,
  updateCaptions,
} from "@/studio/ai/actions";
import { planRestore } from "@/studio/ai/restore-plan";
import { selectionToSourceRange } from "@/studio/ai/transcript";
import {
  correctedWords,
  keepOnlyCutRanges,
  restoreSourceRange,
  withWordFix,
  wordBounds,
} from "@/studio/ai/word-edits";
import { keptWordFlags } from "@/studio/ai/word-timing";
import { followClips } from "@/studio/lib/editing/follow-clips";
import { fitTransitions } from "@/studio/lib/editing/main-track";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";
import type { TranscriptWord } from "@/studio/types";

const NOTHING: SilenceSummary = { count: 0, removedMs: 0 };

/** Cuts the words `from` to `to` (inclusive) out of the video: one undo step. */
export const cutWords = (
  editor: VideoEditorStore,
  from: number,
  to: number
): SilenceSummary => {
  const transcript = speechTranscript(editor);
  const range = transcript
    ? selectionToSourceRange(transcript.words, from, to)
    : null;
  if (!range) {
    return NOTHING;
  }
  const words = Math.abs(to - from) + 1;
  return cutSourceRanges(
    editor,
    [range],
    () => `Delete ${plural(words, "word", "words")}`
  );
};

/**
 * "Keep only": cuts everything of the recording before and after the words
 * `from` to `to`, so only they are left of it. Words inside the selection
 * that were already cut stay cut. Other media on the main track stays.
 */
export const keepOnlyWords = (
  editor: VideoEditorStore,
  from: number,
  to: number
): SilenceSummary => {
  const transcript = speechTranscript(editor);
  const bounds = transcript ? wordBounds(transcript.words, from, to) : null;
  if (!(transcript && bounds)) {
    return NOTHING;
  }
  const { project, edit } = editor.getState();
  const kept = keptWordFlags(transcript.words, edit.clips);
  // Keeping only words that are all cut would leave nothing of the recording.
  if (!kept.slice(bounds[0], bounds[1] + 1).includes(true)) {
    return NOTHING;
  }
  const { sources } = project;
  const ranges = keepOnlyCutRanges(
    transcript.words,
    from,
    to,
    sources.display.durationMs
  );
  const words = Math.abs(to - from) + 1;
  return cutSourceRanges(
    editor,
    ranges,
    () => `Keep ${plural(words, "word", "words")}`
  );
};

export interface RestoreSummary {
  /** Gaps that came back. */
  count: number;
  /** Output time added (ms). */
  addedMs: number;
}

/**
 * Brings the words `from` to `to` back into the video, with the pauses
 * between them: one undo step. Words already in the video stay as they are,
 * and nothing comes back while the video lane is locked.
 */
export const restoreWords = (
  editor: VideoEditorStore,
  from: number,
  to: number
): RestoreSummary => {
  const transcript = speechTranscript(editor);
  if (!transcript || isVideoLocked(editor)) {
    return { count: 0, addedMs: 0 };
  }
  const { edit, project } = editor.getState();
  const kept = keptWordFlags(transcript.words, edit.clips);
  const range = restoreSourceRange(transcript.words, kept, from, to);
  if (!range) {
    return { count: 0, addedMs: 0 };
  }
  const plan = planRestore(
    edit.clips,
    [range],
    project.sources.display.durationMs
  );
  if (plan.restored.length === 0) {
    return { count: 0, addedMs: 0 };
  }
  const words = Math.abs(to - from) + 1;
  editor
    .getState()
    .applyEdit(
      (current) => followClips(current, fitTransitions(plan.clips)),
      `Restore ${plural(words, "word", "words")}`
    );
  return { count: plan.restored.length, addedMs: plan.addedOutputMs };
};

/** The speech transcript's words with their corrected text, or null. */
export const editedWords = (
  editor: VideoEditorStore
): readonly TranscriptWord[] | null => {
  const transcript = speechTranscript(editor);
  return transcript
    ? correctedWords(
        transcript.words,
        editor.getState().edit.captions.wordFixes
      )
    : null;
};

/**
 * Sets what word `index` says in the transcript and the captions: one undo
 * step. Empty text, or the text the model heard, undoes the correction.
 * Returns false when nothing changed.
 */
export const correctWord = (
  editor: VideoEditorStore,
  index: number,
  text: string
): boolean => {
  const transcript = speechTranscript(editor);
  const bounds = transcript ? wordBounds(transcript.words, index, index) : null;
  if (!(transcript && bounds) || bounds[0] !== index) {
    return false;
  }
  const { captions } = editor.getState().edit;
  const fixes = withWordFix(captions.wordFixes, transcript.words[index], text);
  const before = captions.wordFixes ?? {};
  const same =
    Object.keys(fixes).length === Object.keys(before).length &&
    Object.entries(fixes).every(([key, value]) => before[key] === value);
  if (same) {
    return false;
  }
  updateCaptions(editor, { wordFixes: fixes }, "Correct word");
  return true;
};
