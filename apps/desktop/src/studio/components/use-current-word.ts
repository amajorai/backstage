import { type RefObject, useEffect } from "react";
import { wordIndexAtOutput } from "@/studio/ai/transcript";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";
import type { TranscriptWord } from "@/studio/types";

const CURRENT_ATTRIBUTE = "data-current";

/**
 * Lights up the word under the playhead in the transcript list, and keeps it
 * in view while playing. Written to the DOM directly: the playhead moves
 * every frame and the list can hold thousands of words.
 */
export const useCurrentWord = (
  listRef: RefObject<HTMLDivElement | null>,
  store: VideoEditorStore,
  words: readonly TranscriptWord[] | null
): void => {
  useEffect(() => {
    if (!words) {
      return;
    }
    let current = -1;
    const mark = (outputMs: number, follow: boolean, force: boolean) => {
      const list = listRef.current;
      const index = wordIndexAtOutput(
        words,
        store.getState().edit.clips,
        outputMs
      );
      if (!list || (index === current && !force)) {
        return;
      }
      list
        .querySelector(`[${CURRENT_ATTRIBUTE}]`)
        ?.removeAttribute(CURRENT_ATTRIBUTE);
      current = index;
      if (index < 0) {
        return;
      }
      const element = list.querySelector(`[data-index="${index}"]`);
      element?.setAttribute(CURRENT_ATTRIBUTE, "");
      if (follow && element instanceof HTMLElement) {
        element.scrollIntoView({ block: "nearest" });
      }
    };
    mark(store.getState().playheadMs, false, true);
    return store.subscribe((state, previous) => {
      if (
        state.playheadMs !== previous.playheadMs ||
        state.edit !== previous.edit
      ) {
        // A new edit can re-render the word: mark it again.
        mark(state.playheadMs, state.playing, state.edit !== previous.edit);
      }
    });
  }, [listRef, store, words]);
};
