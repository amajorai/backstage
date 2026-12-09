import { useMemo } from "react";
import { click, delete_ } from "@/lib/sounds";
import type { AiEditorStore } from "@/studio/ai/ai-editor-store";
import { wordSeekTime } from "@/studio/ai/transcript";
import { selectionBounds } from "@/studio/ai/transcript-view";
import {
  correctWord,
  cutWords,
  keepOnlyWords,
  restoreWords,
} from "@/studio/ai/word-actions";
import { selectionCounts } from "@/studio/ai/word-edits";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";
import type { TranscriptWord } from "@/studio/types";

export interface TranscriptCommands {
  /** Cuts the selected words that are still in the video. */
  cut: () => void;
  /** Brings the selected words that were cut back. */
  restore: () => void;
  /** Delete and Backspace: cut, or restore when every selected word is cut. */
  toggle: () => void;
  /** Cuts everything of the recording around the selection. */
  keepOnly: () => void;
  /** Sets what word `index` says. */
  correct: (index: number, text: string) => void;
  /** Moves the playhead to a word that is still in the video. */
  seekTo: (index: number) => void;
}

/**
 * What the transcript panel does to the video. The selection stays after a
 * cut or a restore, so Delete twice puts the words back.
 */
export const useTranscriptCommands = (
  store: VideoEditorStore,
  ai: AiEditorStore,
  words: readonly TranscriptWord[] | null,
  kept: readonly boolean[]
): TranscriptCommands =>
  useMemo(() => {
    const bounds = () => selectionBounds(ai.getState().wordSelection);
    const cut = () => {
      const range = bounds();
      if (range && cutWords(store, range[0], range[1]).count > 0) {
        delete_();
      }
    };
    const restore = () => {
      const range = bounds();
      if (range && restoreWords(store, range[0], range[1]).count > 0) {
        click();
      }
    };
    return {
      cut,
      restore,
      toggle: () => {
        const range = bounds();
        if (!range) {
          return;
        }
        if (selectionCounts(kept, range[0], range[1]).kept > 0) {
          cut();
        } else {
          restore();
        }
      },
      keepOnly: () => {
        const range = bounds();
        if (range && keepOnlyWords(store, range[0], range[1]).count > 0) {
          delete_();
        }
      },
      correct: (index, text) => {
        if (correctWord(store, index, text)) {
          click();
        }
      },
      seekTo: (index) => {
        const word = words?.[index];
        const seek = word
          ? wordSeekTime(word, store.getState().edit.clips)
          : null;
        if (seek !== null) {
          store.getState().setPlaying(false);
          store.getState().setPlayhead(seek);
        }
      },
    };
  }, [store, ai, words, kept]);
