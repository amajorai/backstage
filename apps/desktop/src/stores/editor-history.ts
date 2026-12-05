import type { Layer, Page } from "@/stores/use-editor-store";

/**
 * Undo history of the editor store: pure steps that take the current document
 * and return the state to set. Pages are kept by reference (B3): every store
 * action replaces pages, page and layer objects instead of mutating them, so
 * an old entry can never change.
 *
 * past[i].label is the action that moves FROM past[i].pages to the next state;
 * future[i].label is the action that leads TO future[i].pages. pageIndex goes
 * with the label: the page that action was made on, so undo and redo show the
 * page where the change happens (B4).
 */

export interface UserGuides {
  h: number[];
  v: number[];
}

export interface HistoryEntry {
  pages: Page[];
  label: string;
  /** Page the labelled action was made on (absent in entries made before 1.6.0). */
  pageIndex?: number;
  userGuides: UserGuides;
  canvasWidth: number;
  canvasHeight: number;
}

/** The store fields history reads. */
export interface HistoryDoc {
  pages: Page[];
  activePageIndex: number;
  activeLayerIds: string[];
  userGuides: UserGuides;
  canvasWidth: number;
  canvasHeight: number;
  historyPast: HistoryEntry[];
  historyFuture: HistoryEntry[];
  historyIndex: number;
}

/** The store fields a history step sets. */
export interface HistoryChange {
  historyPast: HistoryEntry[];
  historyFuture: HistoryEntry[];
  historyIndex: number;
  pages?: Page[];
  activePageIndex?: number;
  layers?: Layer[];
  activeLayerIds?: string[];
  userGuides?: UserGuides;
  canvasWidth?: number;
  canvasHeight?: number;
}

export const MAX_HISTORY_ENTRIES = 50;

interface ActionTag {
  label: string;
  pageIndex: number;
}

const cloneGuides = (guides: UserGuides): UserGuides => ({
  h: [...guides.h],
  v: [...guides.v],
});

const tagOf = (entry: HistoryEntry, fallbackPage: number): ActionTag => ({
  label: entry.label,
  pageIndex: entry.pageIndex ?? fallbackPage,
});

/** The current document as a history entry carrying the given action tag. */
const snapshot = (doc: HistoryDoc, tag: ActionTag): HistoryEntry => ({
  pages: doc.pages,
  label: tag.label,
  pageIndex: tag.pageIndex,
  userGuides: cloneGuides(doc.userGuides),
  canvasWidth: doc.canvasWidth,
  canvasHeight: doc.canvasHeight,
});

/** Store fields that show `entry` on page `pageIndex` (clamped to its pages). */
const restore = (
  doc: HistoryDoc,
  entry: HistoryEntry,
  pageIndex: number
): Omit<HistoryChange, "historyPast" | "historyFuture" | "historyIndex"> => {
  const page = Math.max(0, Math.min(pageIndex, entry.pages.length - 1));
  const layers = entry.pages[page].layers;
  const existing = new Set(layers.map((l) => l.id));
  return {
    pages: entry.pages,
    activePageIndex: page,
    layers,
    // Never keep a selection of layers the restored page does not have
    activeLayerIds: doc.activeLayerIds.filter((id) => existing.has(id)),
    userGuides: cloneGuides(entry.userGuides),
    canvasWidth: entry.canvasWidth,
    canvasHeight: entry.canvasHeight,
  };
};

/** Records the state BEFORE the labelled action, made on the active page. */
export const pushStep = (doc: HistoryDoc, label: string): HistoryChange => {
  const past = [
    ...doc.historyPast,
    snapshot(doc, { label, pageIndex: doc.activePageIndex }),
  ];
  if (past.length > MAX_HISTORY_ENTRIES) {
    past.shift();
  }
  return {
    historyPast: past,
    historyFuture: [],
    historyIndex: doc.historyIndex + 1,
  };
};

export const undoStep = (doc: HistoryDoc): HistoryChange | null => {
  const prev = doc.historyPast.at(-1);
  if (!prev) {
    return null;
  }
  const tag = tagOf(prev, doc.activePageIndex);
  return {
    historyPast: doc.historyPast.slice(0, -1),
    historyFuture: [snapshot(doc, tag), ...doc.historyFuture],
    historyIndex: doc.historyIndex - 1,
    ...restore(doc, prev, tag.pageIndex),
  };
};

export const redoStep = (doc: HistoryDoc): HistoryChange | null => {
  const [next, ...rest] = doc.historyFuture;
  if (!next) {
    return null;
  }
  const tag = tagOf(next, doc.activePageIndex);
  return {
    historyPast: [...doc.historyPast, snapshot(doc, tag)],
    historyFuture: rest,
    historyIndex: doc.historyIndex + 1,
    ...restore(doc, next, tag.pageIndex),
  };
};

/**
 * Jump to a row of the History panel. Rows are the full timeline
 * [past..., current, future...]; panelIndex is a row number.
 */
export const jumpStep = (
  doc: HistoryDoc,
  panelIndex: number
): HistoryChange | null => {
  const { historyPast: past, historyFuture: future } = doc;
  const currentPos = past.length;
  const current = snapshot(doc, { label: "", pageIndex: doc.activePageIndex });
  const timeline = [...past, current, ...future];
  if (
    panelIndex === currentPos ||
    panelIndex < 0 ||
    panelIndex >= timeline.length
  ) {
    return null;
  }
  // Tag of the action that leads TO timeline[pos] (pos >= 1)
  const leadingTag = (pos: number): ActionTag =>
    pos <= currentPos
      ? tagOf(past[pos - 1], doc.activePageIndex)
      : tagOf(future[pos - currentPos - 1], doc.activePageIndex);
  const retag = (entry: HistoryEntry, tag: ActionTag): HistoryEntry => ({
    ...entry,
    label: tag.label,
    pageIndex: tag.pageIndex,
  });
  const newPast = timeline
    .slice(0, panelIndex)
    .map((entry, pos) => retag(entry, leadingTag(pos + 1)));
  const newFuture = timeline
    .slice(panelIndex + 1)
    .map((entry, i) => retag(entry, leadingTag(panelIndex + 1 + i)));
  // Back: show the page of the earliest undone action; forward: the latest redone
  const shownPage =
    panelIndex < currentPos
      ? leadingTag(panelIndex + 1).pageIndex
      : leadingTag(panelIndex).pageIndex;
  return {
    historyPast: newPast,
    historyFuture: newFuture,
    historyIndex: doc.historyIndex + (panelIndex - currentPos),
    ...restore(doc, timeline[panelIndex], shownPage),
  };
};
