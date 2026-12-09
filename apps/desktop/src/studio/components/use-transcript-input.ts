import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
  useEffect,
  useRef,
} from "react";
import type { AiEditorStore } from "@/studio/ai/ai-editor-store";
import {
  isSelectionKey,
  moveSelection,
  selectAll,
  type WordSelection,
} from "@/studio/ai/transcript-view";
import type { TranscriptCommands } from "@/studio/components/use-transcript-commands";

/** Distance from the top or bottom edge where a drag scrolls the list (px). */
const EDGE_PX = 28;
/** Most a drag scrolls per frame at the very edge (px). */
const MAX_SCROLL_PX = 14;

interface Drag {
  pointerId: number;
  /** The word pressed. */
  index: number;
  shift: boolean;
  /** The pointer reached another word: a drag, not a click. */
  moved: boolean;
  x: number;
  y: number;
  frame: number;
}

const wordIndexOf = (
  list: HTMLElement,
  element: Element | null
): number | null => {
  const word = element?.closest<HTMLElement>("[data-index]");
  if (!(word && list.contains(word))) {
    return null;
  }
  const index = Number(word.dataset.index);
  return Number.isInteger(index) ? index : null;
};

const isEditorInput = (target: EventTarget | null): boolean =>
  target instanceof HTMLInputElement;

export interface TranscriptInput {
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (event: PointerEvent<HTMLDivElement>) => void;
  onDoubleClick: (event: MouseEvent<HTMLDivElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
}

/**
 * Mouse and keyboard of the transcript word list. A click selects a word and
 * moves the playhead to it, Shift+click and a drag select a range (the list
 * scrolls when the drag reaches its edge), a double click corrects a word.
 * Keys: arrows (with Shift to extend), Home, End, Ctrl/Cmd+A, Delete and
 * Backspace (cut, or restore when the words are already cut), Enter or F2
 * (correct the word), Escape. Ctrl/Cmd+Z is left to the editor's undo.
 */
export const useTranscriptInput = (
  listRef: RefObject<HTMLDivElement | null>,
  ai: AiEditorStore,
  count: number,
  commands: TranscriptCommands,
  startEdit: (index: number) => void
): TranscriptInput => {
  const drag = useRef<Drag | null>(null);

  useEffect(
    () => () => {
      if (drag.current) {
        cancelAnimationFrame(drag.current.frame);
      }
    },
    []
  );

  const select = (selection: WordSelection | null) => {
    const current = ai.getState().wordSelection;
    if (
      current?.anchor !== selection?.anchor ||
      current?.focus !== selection?.focus
    ) {
      ai.setState({ wordSelection: selection });
    }
  };

  const extendTo = (list: HTMLElement, state: Drag) => {
    const index = wordIndexOf(
      list,
      document.elementFromPoint(state.x, state.y)
    );
    const anchor = ai.getState().wordSelection?.anchor;
    if (index === null || anchor === undefined) {
      return;
    }
    if (index !== state.index) {
      state.moved = true;
    }
    select({ anchor, focus: index });
  };

  /** While the pointer is near an edge, scrolls and extends every frame. */
  const autoScroll = () => {
    const list = listRef.current;
    const state = drag.current;
    if (!(list && state)) {
      return;
    }
    const rect = list.getBoundingClientRect();
    const above = rect.top + EDGE_PX - state.y;
    const below = state.y - (rect.bottom - EDGE_PX);
    const depth = Math.max(above, below);
    if (depth <= 0) {
      state.frame = 0;
      return;
    }
    const step = Math.ceil(Math.min(1, depth / EDGE_PX) * MAX_SCROLL_PX);
    list.scrollTop += above > 0 ? -step : step;
    // The word under the edge of the list, not the pointer outside it.
    const y = Math.min(Math.max(state.y, rect.top + 2), rect.bottom - 2);
    extendTo(list, { ...state, y });
    state.moved = true;
    state.frame = requestAnimationFrame(autoScroll);
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>): Drag | null => {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) {
      return null;
    }
    cancelAnimationFrame(state.frame);
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    return state;
  };

  const reveal = (index: number) => {
    listRef.current
      ?.querySelector(`[data-index="${index}"]`)
      ?.scrollIntoView({ block: "nearest" });
  };

  /** What Ctrl/Cmd with a key does in the list, or null when it is not ours. */
  const commandKeyAction = (key: string): (() => void) | null =>
    key.toLowerCase() === "a" ? () => select(selectAll(count)) : null;

  /** What a key without Ctrl/Cmd does in the list, or null when it is not ours. */
  const plainKeyAction = (key: string, shift: boolean): (() => void) | null => {
    const selection = ai.getState().wordSelection;
    if (isSelectionKey(key)) {
      return () => {
        const next = moveSelection(selection, key, shift, count);
        select(next);
        if (next) {
          reveal(next.focus);
          if (!shift) {
            commands.seekTo(next.focus);
          }
        }
      };
    }
    if (!selection) {
      return null;
    }
    switch (key) {
      case "Delete":
      case "Backspace":
        return commands.toggle;
      case "Enter":
      case "F2":
        return () => startEdit(selection.focus);
      case "Escape":
        return () => select(null);
      default:
        return null;
    }
  };

  return {
    onPointerDown: (event) => {
      const list = event.currentTarget;
      if (event.button !== 0 || isEditorInput(event.target)) {
        return;
      }
      const index = wordIndexOf(list, event.target as Element);
      if (index === null) {
        return;
      }
      list.focus({ preventScroll: true });
      const current = ai.getState().wordSelection;
      select(
        event.shiftKey && current
          ? { anchor: current.anchor, focus: index }
          : { anchor: index, focus: index }
      );
      drag.current = {
        pointerId: event.pointerId,
        index,
        shift: event.shiftKey,
        moved: false,
        x: event.clientX,
        y: event.clientY,
        frame: 0,
      };
      list.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event) => {
      const state = drag.current;
      if (!state || state.pointerId !== event.pointerId) {
        return;
      }
      state.x = event.clientX;
      state.y = event.clientY;
      extendTo(event.currentTarget, state);
      if (state.frame === 0) {
        state.frame = requestAnimationFrame(autoScroll);
      }
    },
    onPointerUp: (event) => {
      const state = endDrag(event);
      if (state && !state.moved && !state.shift) {
        commands.seekTo(state.index);
      }
    },
    onPointerCancel: (event) => {
      endDrag(event);
    },
    onDoubleClick: (event) => {
      // The list holds the pointer capture from the press, so the event's
      // target is the list itself: find the word under the pointer instead.
      const index = wordIndexOf(
        event.currentTarget,
        document.elementFromPoint(event.clientX, event.clientY)
      );
      if (index !== null) {
        startEdit(index);
      }
    },
    onKeyDown: (event) => {
      if (isEditorInput(event.target) || event.altKey) {
        return;
      }
      const action =
        event.ctrlKey || event.metaKey
          ? commandKeyAction(event.key)
          : plainKeyAction(event.key, event.shiftKey);
      if (action) {
        // Ours, not the editor's (delete the selected clip, step a frame).
        event.preventDefault();
        event.stopPropagation();
        action();
      }
    },
  };
};
