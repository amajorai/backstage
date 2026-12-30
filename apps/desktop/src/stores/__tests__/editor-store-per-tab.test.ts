import {
  afterEach,
  beforeEach,
  describe,
  expect,
  setSystemTime,
  test,
} from "bun:test";
import {
  disposeEditorStore,
  editorStoreForTab,
  markEditorStoreLoaded,
  openEditorStoreIds,
  peekEditorStore,
  useLiveHistoryIndexes,
} from "@/stores/editor-store-registry";
import { makePageTab, makeProjectTab } from "@/stores/tab-descriptors";
import type { EditorStore, ShapeLayer } from "@/stores/use-editor-store";
import {
  isEditorTabFocused,
  isTabDirty,
  type TabEntry,
  useTabsStore,
} from "@/stores/use-tabs-store";

const rect = (id: string, x = 10): ShapeLayer => ({
  id,
  type: "shape",
  shapeType: "rect",
  name: id,
  visible: true,
  locked: false,
  x,
  y: 10,
  width: 100,
  height: 50,
  fill: "#ff0000",
  stroke: "",
  strokeWidth: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
  cornerRadius: 0,
});

/** Puts one page with `layers` into a store, with an empty history. */
const load = (store: EditorStore, layers: ShapeLayer[]): void => {
  store.setState({
    pages: [{ id: "page-1", layers }],
    activePageIndex: 0,
    layers,
    activeLayerIds: [],
    historyPast: [],
    historyFuture: [],
    historyIndex: -1,
    canvasWidth: 1280,
    canvasHeight: 720,
  });
};

const xOf = (store: EditorStore, id: string): number | undefined =>
  store.getState().layers.find((layer) => layer.id === id)?.x;

/** One labelled edit, the way the editor does it: push, then change. */
const moveTo = (store: EditorStore, id: string, x: number): void => {
  store.getState().pushHistory("Move");
  store.getState().updateLayer(id, { x });
};

const home = makePageTab("home", "gallery");
const imageA = makeProjectTab("imgA", "thumbA", "Poster");
const imageB = makeProjectTab("imgB", "thumbB", "Banner");

const resetTabs = (tabs: TabEntry[], activeTabId: string): void => {
  useTabsStore.setState({
    tabs,
    activeTabId,
    closedTabs: [],
    splits: [],
    previousActiveTabId: null,
    // Persistence needs Tauri; these tests cover the in-memory rules only.
    savePersistedTabs: async () => undefined,
  });
};

const tabs = () => useTabsStore.getState();

// The registry is module-wide (and Bun loads it once per run, so other test
// files' stores can still be open): free every store before and after each
// test, so no test depends on another one or on the order files run in.
const freeAllStores = () => {
  for (const id of openEditorStoreIds()) {
    disposeEditorStore(id);
  }
};
beforeEach(freeAllStores);
afterEach(() => {
  freeAllStores();
  setSystemTime();
});

describe("one editor store per image tab", () => {
  test("a tab keeps the same store until it is freed, then gets a new one", () => {
    const first = editorStoreForTab("imgA");
    expect(editorStoreForTab("imgA")).toBe(first);
    expect(peekEditorStore("imgA")).toBe(first);
    expect(editorStoreForTab("imgB")).not.toBe(first);
    disposeEditorStore("imgA");
    expect(peekEditorStore("imgA")).toBeUndefined();
    expect(openEditorStoreIds()).toEqual(["imgB"]);
    expect(editorStoreForTab("imgA")).not.toBe(first);
  });

  test("an edit in one image never touches the other", () => {
    const a = editorStoreForTab("imgA");
    const b = editorStoreForTab("imgB");
    load(a, [rect("shared-id")]);
    load(b, [rect("shared-id")]);
    moveTo(a, "shared-id", 300);
    a.getState().addShapeLayer("ellipse");
    a.getState().setActiveTool("brush");
    expect(xOf(a, "shared-id")).toBe(300);
    expect(xOf(b, "shared-id")).toBe(10);
    expect(a.getState().layers).toHaveLength(2);
    expect(b.getState().layers).toHaveLength(1);
    expect(b.getState().activeTool).toBe("select");
    expect(b.getState().historyPast).toHaveLength(0);
  });

  test("undo and redo are per tab", () => {
    const a = editorStoreForTab("imgA");
    const b = editorStoreForTab("imgB");
    load(a, [rect("l")]);
    load(b, [rect("l")]);
    moveTo(a, "l", 100);
    moveTo(b, "l", 200);
    moveTo(b, "l", 250);
    a.getState().undo();
    expect(xOf(a, "l")).toBe(10);
    expect(xOf(b, "l")).toBe(250);
    b.getState().undo();
    expect(xOf(b, "l")).toBe(200);
    expect(xOf(a, "l")).toBe(10);
    a.getState().redo();
    expect(xOf(a, "l")).toBe(100);
    expect(b.getState().historyFuture).toHaveLength(1);
  });

  test("selection is per tab", () => {
    const a = editorStoreForTab("imgA");
    const b = editorStoreForTab("imgB");
    load(a, [rect("one"), rect("two")]);
    load(b, [rect("one"), rect("two")]);
    a.getState().setActiveLayers(["two"]);
    expect(a.getState().activeLayerIds).toEqual(["two"]);
    expect(b.getState().activeLayerIds).toEqual([]);
  });

  test("a nudge in one tab never joins a nudge burst of another", () => {
    setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const a = editorStoreForTab("imgA");
    const b = editorStoreForTab("imgB");
    load(a, [rect("l")]);
    load(b, [rect("l")]);
    // B already has one step, so its history index equals A's after A's
    // nudge: with nudge memory shared by both, B's nudge would merge.
    moveTo(b, "l", 50);
    a.getState().nudgeLayers(["l"], 1, 0);
    expect(a.getState().historyIndex).toBe(b.getState().historyIndex);
    b.getState().nudgeLayers(["l"], 1, 0);
    expect(b.getState().historyPast).toHaveLength(2);
    expect(xOf(b, "l")).toBe(51);
    // A's own burst still merges into one step.
    a.getState().nudgeLayers(["l"], 1, 0);
    expect(a.getState().historyPast).toHaveLength(1);
    expect(xOf(a, "l")).toBe(12);
  });

  test("layers copied in one image paste into another", () => {
    const a = editorStoreForTab("imgA");
    const b = editorStoreForTab("imgB");
    load(a, [rect("source", 40)]);
    load(b, []);
    a.getState().setActiveLayers(["source"]);
    a.getState().copyLayers();
    b.getState().pasteLayers();
    expect(b.getState().layers).toHaveLength(1);
    expect(b.getState().layers[0]?.id).not.toBe("source");
    expect(a.getState().layers).toHaveLength(1);
  });

  test("the tab strip sees the live history of each tab", () => {
    const a = editorStoreForTab("imgA");
    const b = editorStoreForTab("imgB");
    load(a, [rect("l")]);
    load(b, [rect("l")]);
    moveTo(a, "l", 1);
    moveTo(a, "l", 2);
    moveTo(b, "l", 3);
    expect(useLiveHistoryIndexes.getState()).toEqual({ imgA: 1, imgB: 0 });
    const dirtyA = { ...imageA, savedHistoryIndex: 1 };
    expect(isTabDirty(dirtyA, useLiveHistoryIndexes.getState().imgA)).toBe(
      false
    );
    expect(isTabDirty(imageB, useLiveHistoryIndexes.getState().imgB)).toBe(
      true
    );
    disposeEditorStore("imgA");
    expect(useLiveHistoryIndexes.getState()).toEqual({ imgB: 0 });
  });
});

describe("image tabs and their stores in the tab store", () => {
  beforeEach(() => resetTabs([home, imageA, imageB], "imgA"));

  test("only the focused pane counts as focused", () => {
    tabs().splitPane("imgB", "imgA", "right");
    tabs().setActiveTab("imgA");
    expect(isEditorTabFocused("imgA")).toBe(true);
    expect(isEditorTabFocused("imgB")).toBe(false);
    tabs().setActiveTab("imgB");
    expect(isEditorTabFocused("imgA")).toBe(false);
    expect(isEditorTabFocused("imgB")).toBe(true);
  });

  test("closing an image frees its store and keeps its work for reopening", () => {
    const a = editorStoreForTab("imgA");
    const b = editorStoreForTab("imgB");
    load(a, [rect("l")]);
    load(b, [rect("l")]);
    markEditorStoreLoaded("imgA");
    moveTo(a, "l", 77);
    tabs().closeTab("imgA");
    expect(peekEditorStore("imgA")).toBeUndefined();
    // The other image is untouched.
    expect(peekEditorStore("imgB")).toBe(b);
    expect(xOf(b, "l")).toBe(10);
    const closed = tabs().closedTabs[0];
    expect(closed?.kind === "project" && closed.snapshot?.layers[0]?.x).toBe(
      77
    );
    tabs().reopenClosedTab();
    const reopened = tabs().tabs.find(
      (tab) => tab.kind === "project" && tab.thumbnailId === "thumbA"
    );
    expect(reopened?.id).not.toBe("imgA");
    expect(
      reopened?.kind === "project" && reopened.snapshot?.historyIndex
    ).toBe(0);
  });

  test("a tab closed before its editor loads reopens the project, not an empty canvas", () => {
    // The pane rendered, so the store is there, but nothing is loaded yet
    editorStoreForTab("imgA");
    tabs().duplicateTab("imgA");
    const copy = tabs().tabs.find((tab) => tab.id === tabs().activeTabId);
    expect(copy).toMatchObject({ kind: "project", thumbnailId: "thumbA" });
    expect(copy?.kind === "project" && copy.snapshot).toBeFalsy();
    tabs().closeTab("imgA");
    tabs().reopenClosedTab();
    const reopened = tabs().tabs.find((tab) => tab.id === tabs().activeTabId);
    expect(reopened).toMatchObject({ kind: "project", thumbnailId: "thumbA" });
    expect(reopened?.kind === "project" && reopened.snapshot).toBeFalsy();
  });

  test("a reopened tab closed again before it loads keeps its work", () => {
    const a = editorStoreForTab("imgA");
    load(a, [rect("l")]);
    markEditorStoreLoaded("imgA");
    moveTo(a, "l", 77);
    tabs().closeTab("imgA");
    tabs().reopenClosedTab();
    const again = tabs().activeTabId ?? "";
    editorStoreForTab(again);
    tabs().closeTab(again);
    const closed = tabs().closedTabs[0];
    expect(closed?.kind === "project" && closed.snapshot?.layers[0]?.x).toBe(
      77
    );
  });

  test("the first edit of an opened project counts as not saved", () => {
    // An opened project is marked saved at -1, where its history starts
    const a = editorStoreForTab("imgA");
    load(a, [rect("l")]);
    expect(isTabDirty(imageA, useLiveHistoryIndexes.getState().imgA)).toBe(
      false
    );
    moveTo(a, "l", 77);
    expect(isTabDirty(imageA, useLiveHistoryIndexes.getState().imgA)).toBe(
      true
    );
  });

  test("after Save as new, closing and reopening stays with the copy", () => {
    load(editorStoreForTab("imgA"), [rect("l")]);
    tabs().moveTabToProject("imgA", "thumbCopy", "Poster (Copy)");
    tabs().closeTab("imgA");
    tabs().reopenClosedTab();
    const reopened = tabs().tabs.find((tab) => tab.id === tabs().activeTabId);
    expect(reopened).toMatchObject({
      name: "Poster (Copy)",
      thumbnailId: "thumbCopy",
    });
    // The original has no tab now, so opening it makes one.
    expect(
      tabs().tabs.some(
        (tab) => tab.kind === "project" && tab.thumbnailId === "thumbA"
      )
    ).toBe(false);
  });

  test("closing the other tabs frees every store but the kept one", () => {
    editorStoreForTab("imgA");
    const b = editorStoreForTab("imgB");
    tabs().closeOtherTabs("imgB");
    expect(openEditorStoreIds()).toEqual(["imgB"]);
    expect(peekEditorStore("imgB")).toBe(b);
  });

  test("a duplicate starts from the live work and then goes its own way", () => {
    const a = editorStoreForTab("imgA");
    load(a, [rect("l")]);
    markEditorStoreLoaded("imgA");
    moveTo(a, "l", 120);
    tabs().duplicateTab("imgA");
    const copy = tabs().tabs.find(
      (tab) => tab.kind === "project" && tab.id !== "imgA" && tab.id !== "imgB"
    );
    expect(copy?.kind === "project" && copy.snapshot?.layers[0]?.x).toBe(120);
    // The copy has no store yet: its editor seeds one from the snapshot.
    expect(peekEditorStore(copy?.id)).toBeUndefined();
    moveTo(a, "l", 5);
    expect(copy?.kind === "project" && copy.snapshot?.layers[0]?.x).toBe(120);
  });
});
