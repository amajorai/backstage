import { useEffect } from "react";
import { shortcutKey } from "@/lib/shortcut-key";
import { timelineDuration } from "@/studio/lib/editing/frame";
import { frameMs } from "@/studio/lib/format";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";

const LARGE_STEP_MS = 1000;

/** Input types that take no typed text. */
const NON_TEXT_INPUT_TYPES = new Set([
  "range",
  "checkbox",
  "radio",
  "button",
  "color",
  "file",
]);

/** True for elements that take typed text. */
const isTextTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  if (target instanceof HTMLInputElement) {
    return !NON_TEXT_INPUT_TYPES.has(target.type);
  }
  return (
    target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
  );
};

/** Keys a focused slider uses itself. */
const SLIDER_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

const isSliderTarget = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  (target.closest("[role='slider']") !== null ||
    (target instanceof HTMLInputElement && target.type === "range"));

/**
 * True inside an open dialog, popover or menu. It has the keyboard: S, Z, T or
 * Delete pressed there must not change the video behind it.
 */
const isInOverlay = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  target.closest(
    "[role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']"
  ) !== null;

/**
 * True for controls that only Space can operate. Buttons and switches are NOT
 * here: Enter presses them, so Space is free to play and pause wherever the
 * focus is, as in every video editor.
 */
const needsSpace = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  target.closest(
    "[role='checkbox'], [role='radio'], [role='menuitem'], [role='menuitemcheckbox'], [role='menuitemradio'], [role='option']"
  ) !== null;

/** True for a key press that belongs to the page, not to the editor. */
const isForeignKey = (event: KeyboardEvent): boolean =>
  event.defaultPrevented ||
  event.isComposing ||
  isTextTarget(event.target) ||
  // A slider keeps its own keys; Space, S and Z still reach the editor, so
  // "drag a slider, press Space to see it" works.
  (SLIDER_KEYS.has(event.key) && isSliderTarget(event.target));

/** Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl+Y. */
const handleHistoryKey = (
  event: KeyboardEvent,
  key: string,
  state: { undo: () => void; redo: () => void }
): void => {
  if (key === "z" && !event.shiftKey) {
    event.preventDefault();
    state.undo();
  } else if (
    (key === "z" && event.shiftKey) ||
    (key === "y" && event.ctrlKey)
  ) {
    event.preventDefault();
    state.redo();
  }
};

type EditorState = ReturnType<VideoEditorStore["getState"]>;
type KeyAction = (event: KeyboardEvent, state: EditorState) => void;

const stepPlayhead = (
  event: KeyboardEvent,
  state: EditorState,
  direction: -1 | 1
): void => {
  event.preventDefault();
  const step = event.shiftKey
    ? LARGE_STEP_MS
    : frameMs(state.project.sources.display.fps);
  state.setPlaying(false);
  state.setPlayhead(state.playheadMs + direction * step);
};

const removeSelection: KeyAction = (event, state) => {
  if (!state.selection) {
    return;
  }
  event.preventDefault();
  state.removeSelection();
};

/** Plain keys (no Ctrl, Cmd or Alt). Letters are lower case. */
const KEY_ACTIONS: Record<string, KeyAction | undefined> = {
  " ": (event, state) => {
    if (needsSpace(event.target)) {
      return;
    }
    // Also stops the focused button from being pressed by this Space.
    event.preventDefault();
    if (!event.repeat) {
      state.togglePlaying();
    }
  },
  s: (event, state) => {
    event.preventDefault();
    state.splitAtPlayhead();
  },
  z: (event, state) => {
    event.preventDefault();
    state.addZoomAtPlayhead();
  },
  t: (event, state) => {
    event.preventDefault();
    state.addTitle();
  },
  Delete: removeSelection,
  Backspace: removeSelection,
  ArrowLeft: (event, state) => stepPlayhead(event, state, -1),
  ArrowRight: (event, state) => stepPlayhead(event, state, 1),
  Home: (event, state) => {
    event.preventDefault();
    state.setPlayhead(0);
  },
  End: (event, state) => {
    event.preventDefault();
    state.setPlaying(false);
    state.setPlayhead(timelineDuration(state.edit));
  },
  Escape: (_event, state) => {
    if (state.selection) {
      state.select(null);
    }
  },
};

/**
 * Editor keyboard shortcuts. Bound ONLY while `isActive` (the tab is visible)
 * and never while typing in an input, textarea, select or contenteditable.
 */
export const useEditorShortcuts = (
  store: VideoEditorStore | null,
  isActive: boolean
): void => {
  useEffect(() => {
    if (!(store && isActive)) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (isForeignKey(event)) {
        return;
      }
      const state = store.getState();
      const key = shortcutKey(event);

      if (event.ctrlKey || event.metaKey) {
        handleHistoryKey(event, key, state);
        return;
      }
      if (event.altKey || isInOverlay(event.target)) {
        return;
      }
      KEY_ACTIONS[key]?.(event, state);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [store, isActive]);
};
