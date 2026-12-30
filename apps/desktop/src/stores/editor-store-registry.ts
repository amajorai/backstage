import { create } from "zustand";
import {
  createEditorStore,
  type EditorSnapshot,
  type EditorState,
  type EditorStore,
} from "@/stores/use-editor-store";

// One editor store per open image tab, keyed by tab id. Created when the
// tab's pane first renders, freed when the tab leaves the strip.

interface RegistryEntry {
  store: EditorStore;
  unsubscribe: () => void;
  /** The editor has loaded (or is loading) the tab's work into the store. */
  loaded: boolean;
}

const registry = new Map<string, RegistryEntry>();

/**
 * The live `historyIndex` of every image tab that has a store, so the tab
 * strip can mark unsaved work on each tab, not only the focused one.
 */
export const useLiveHistoryIndexes = create<Record<string, number>>(() => ({}));

/**
 * The store of one image tab, created on first use. It lives until the tab
 * is closed (`disposeEditorStore`), also while the tab is out of sight.
 */
export const editorStoreForTab = (tabId: string): EditorStore => {
  const existing = registry.get(tabId);
  if (existing) {
    return existing.store;
  }
  const store = createEditorStore();
  const unsubscribe = store.subscribe((state, prev) => {
    if (state.historyIndex !== prev.historyIndex) {
      useLiveHistoryIndexes.setState({ [tabId]: state.historyIndex });
    }
  });
  // No write to `useLiveHistoryIndexes` here: this runs while a pane renders.
  // Until the first change the tab strip reads the tab's snapshot instead.
  registry.set(tabId, { store, unsubscribe, loaded: false });
  return store;
};

/** True once the tab's editor started loading its work into the store. */
export const isEditorStoreLoaded = (tabId: string): boolean =>
  registry.get(tabId)?.loaded ?? false;

/** Called by the editor when it starts loading the tab's work. */
export const markEditorStoreLoaded = (tabId: string): void => {
  const entry = registry.get(tabId);
  if (entry) {
    entry.loaded = true;
  }
};

// Stores whose project is still loading, or could not be read. They hold an
// empty canvas that must never be saved or kept as if it were the project.
const withoutProject = new WeakSet<EditorStore>();

/** False while the store holds an empty canvas instead of its project. */
export const holdsProject = (store: EditorStore): boolean =>
  !withoutProject.has(store);

export const setHoldsProject = (store: EditorStore, holds: boolean): void => {
  if (holds) {
    withoutProject.delete(store);
  } else {
    withoutProject.add(store);
  }
};

/** The store of an image tab, if it has one. Never creates. */
export const peekEditorStore = (
  tabId: string | null | undefined
): EditorStore | undefined => (tabId ? registry.get(tabId)?.store : undefined);

/** Frees the store of a closed image tab. */
export const disposeEditorStore = (tabId: string): void => {
  const entry = registry.get(tabId);
  if (!entry) {
    return;
  }
  entry.unsubscribe();
  registry.delete(tabId);
  const { [tabId]: _gone, ...rest } = useLiveHistoryIndexes.getState();
  useLiveHistoryIndexes.setState(rest, true);
};

/** Tab ids that hold a store right now. */
export const openEditorStoreIds = (): string[] => [...registry.keys()];

/** The editor state a tab rests in when it is closed or duplicated. */
export const captureEditorSnapshot = (
  state: EditorState,
  savedHistoryIndex: number
): EditorSnapshot => ({
  pages: state.pages,
  activePageIndex: state.activePageIndex,
  layers: state.layers,
  activeLayerIds: state.activeLayerIds,
  activeTool: state.activeTool,
  canvasWidth: state.canvasWidth,
  canvasHeight: state.canvasHeight,
  brushSize: state.brushSize,
  brushColor: state.brushColor,
  brushOpacity: state.brushOpacity,
  magicSelectTolerance: state.magicSelectTolerance,
  historyPast: state.historyPast,
  historyFuture: state.historyFuture,
  historyIndex: state.historyIndex,
  showRulers: state.showRulers,
  showGrid: state.showGrid,
  userGuides: state.userGuides,
  savedHistoryIndex,
});

/** Loads a snapshot into a store (a reopened or duplicated tab). */
export const applyEditorSnapshot = (
  store: EditorStore,
  snapshot: EditorSnapshot
): void => {
  store.setState({
    pages: snapshot.pages,
    activePageIndex: snapshot.activePageIndex,
    layers: snapshot.layers,
    activeLayerIds: snapshot.activeLayerIds,
    activeTool: snapshot.activeTool,
    canvasWidth: snapshot.canvasWidth,
    canvasHeight: snapshot.canvasHeight,
    brushSize: snapshot.brushSize,
    brushColor: snapshot.brushColor,
    brushOpacity: snapshot.brushOpacity,
    magicSelectTolerance: snapshot.magicSelectTolerance,
    historyPast: snapshot.historyPast,
    historyFuture: snapshot.historyFuture,
    historyIndex: snapshot.historyIndex,
    showRulers: snapshot.showRulers,
    showGrid: snapshot.showGrid,
    userGuides: snapshot.userGuides,
  });
};
