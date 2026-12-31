// Undo, redo and the History panel.
import type {
  EditorGet,
  EditorSet,
  EditorState,
  Guides,
  HistoryEntry,
  Page,
} from "@/stores/editor-store/types";
import { keepExistingLayerIds } from "@/stores/editor-store-helpers";

type HistoryActions = Pick<
  EditorState,
  | "canRedo"
  | "canUndo"
  | "endTyping"
  | "jumpToHistory"
  | "pushHistory"
  | "pushHistoryFrom"
  | "redo"
  | "resetHistoryIndex"
  | "typeText"
  | "undo"
>;

const MAX_UNDO_STEPS = 50;

const copyGuides = ({ h, v }: Guides): Guides => ({ h: [...h], v: [...v] });

/**
 * The state now, as an undo step. Pages are kept by reference (B3): every
 * store action replaces pages, page and layer objects instead of mutating
 * them, so an old entry can never change. Deep-cloning here copied every
 * base64 image on each edit.
 */
const entryOf = (
  { canvasHeight, canvasWidth, historyIndex, userGuides }: EditorState,
  pages: Page[],
  label: string
): HistoryEntry => ({
  pages,
  label,
  userGuides: copyGuides(userGuides),
  canvasWidth,
  canvasHeight,
  historyIndex,
});

/**
 * The number of a new state: one above every number in use, also those of the
 * undone states. Counting on from the current one gave the first edit after
 * "save, undo" the number of the saved state, so it showed as saved. `taken`
 * is the highest number of a state that is no longer in the history.
 */
const nextIndex = (
  { historyFuture, historyIndex }: EditorState,
  taken: number
): number =>
  1 +
  historyFuture.reduce(
    (max, entry, i) =>
      Math.max(max, entry.historyIndex ?? historyIndex + i + 1),
    Math.max(historyIndex, taken)
  );

/** What changes when the image goes `steps` back (below 0) or forward. */
function stateAt(
  entry: HistoryEntry,
  { activeLayerIds, activePageIndex, historyIndex }: EditorState,
  steps: number
): Partial<EditorState> {
  const index = Math.min(activePageIndex, entry.pages.length - 1);
  const { layers } = entry.pages[index];
  return {
    pages: entry.pages,
    activePageIndex: index,
    layers,
    activeLayerIds: keepExistingLayerIds(activeLayerIds, layers),
    userGuides: copyGuides(entry.userGuides),
    canvasWidth: entry.canvasWidth,
    canvasHeight: entry.canvasHeight,
    historyIndex: entry.historyIndex ?? historyIndex + steps,
  };
}

/** The undo step of the text that is being typed. */
interface TypingStep {
  /** The history from before the first letter. */
  before: Pick<EditorState, "historyFuture" | "historyIndex" | "historyPast">;
  entry: HistoryEntry | undefined;
  layerId: string;
  text: string;
}

const textOf = ({ layers }: EditorState, layerId: string) => {
  const layer = layers.find(({ id }) => id === layerId);
  return layer?.type === "text" ? layer.text : undefined;
};

export function createHistoryActions(
  set: EditorSet,
  get: EditorGet
): HistoryActions {
  let typing: TypingStep | null = null;
  let takenIndex = Number.NEGATIVE_INFINITY;

  return {
    resetHistoryIndex: (index) => set({ historyIndex: index }),

    pushHistory: (label = "Edit") => get().pushHistoryFrom(get().pages, label),

    pushHistoryFrom: (pages, label = "Edit") => {
      const state = get();
      set({
        historyPast: [...state.historyPast, entryOf(state, pages, label)].slice(
          -MAX_UNDO_STEPS
        ),
        historyFuture: [],
        historyIndex: nextIndex(state, takenIndex),
      });
    },

    typeText: (layerId, text) => {
      const before = get();
      const old = textOf(before, layerId);
      if (old === undefined || old === text) {
        return;
      }
      const { historyFuture, historyIndex, historyPast } = before;
      const isOpen =
        typing?.layerId === layerId && typing.entry === historyPast.at(-1);
      if (isOpen) {
        // A number of its own for each letter: a save halfway holds only the
        // letters up to then
        set({ historyIndex: nextIndex(before, takenIndex) });
      } else {
        before.pushHistory("Edit Text");
        typing = {
          before: { historyFuture, historyIndex, historyPast },
          entry: get().historyPast.at(-1),
          layerId,
          text: old,
        };
      }
      before.updateLayer(layerId, { text });
    },

    endTyping: () => {
      const step = typing;
      typing = null;
      const state = get();
      if (
        step &&
        step.entry === state.historyPast.at(-1) &&
        step.text === textOf(state, step.layerId)
      ) {
        // The old text again: as if nothing was typed. A save may have kept
        // the number of a state in between, so no other state may get it.
        takenIndex = state.historyIndex;
        set(step.before);
      }
    },

    undo: () => {
      const state = get();
      const prev = state.historyPast.at(-1);
      if (prev) {
        set({
          ...stateAt(prev, state, -1),
          historyPast: state.historyPast.slice(0, -1),
          historyFuture: [
            entryOf(state, state.pages, prev.label),
            ...state.historyFuture,
          ],
        });
      }
    },

    redo: () => {
      const state = get();
      const [next, ...remaining] = state.historyFuture;
      if (next) {
        set({
          ...stateAt(next, state, 1),
          historyPast: [
            ...state.historyPast,
            entryOf(state, state.pages, next.label),
          ],
          historyFuture: remaining,
        });
      }
    },

    jumpToHistory: (panelIndex) => {
      const state = get();
      const { historyFuture, historyPast } = state;
      // Full timeline: [past[0], ..., past[N-1], current, future[0], ...]
      const entries = [
        ...historyPast,
        entryOf(state, state.pages, "_current"),
        ...historyFuture,
      ];
      const currentPos = historyPast.length;
      const target = entries[panelIndex];
      if (panelIndex === currentPos || !target) {
        return;
      }
      // Labels follow the same rule as undo/redo: a past entry is labelled with
      // the action that FOLLOWS its state, a future entry with the action that
      // LEADS to it. Slicing the raw entries kept past labels on future entries
      // (each row showed the previous action's name) and put "_current" in the
      // History panel.
      const leadingLabel = (pos: number): string =>
        pos <= currentPos
          ? historyPast[pos - 1].label
          : historyFuture[pos - currentPos - 1].label;
      set({
        ...stateAt(target, state, panelIndex - currentPos),
        historyPast: entries
          .slice(0, panelIndex)
          .map((entry, pos) => ({ ...entry, label: leadingLabel(pos + 1) })),
        historyFuture: entries.slice(panelIndex + 1).map((entry, i) => ({
          ...entry,
          label: leadingLabel(panelIndex + 1 + i),
        })),
      });
    },

    canUndo: () => get().historyPast.length > 0,
    canRedo: () => get().historyFuture.length > 0,
  };
}
