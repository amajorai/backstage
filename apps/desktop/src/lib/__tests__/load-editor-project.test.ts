import { afterEach, describe, expect, test } from "bun:test";
import { installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";

const fake = await installFakeTauri();
installFakeBrowser();
const { loadEditorProject, replacePages } = await import(
  "@/lib/load-editor-project"
);
const {
  disposeEditorStore,
  editorStoreForTab,
  holdsProject,
  markEditorStoreLoaded,
} = await import("@/stores/editor-store-registry");
const { makePageTab, makeProjectTab } = await import(
  "@/stores/tab-descriptors"
);
const { useTabsStore } = await import("@/stores/use-tabs-store");

const LAYERS = `${APP_DATA_DIR}/thumbnails/p1/layers.json`;
const project = { id: "p1", name: "Poster", createdAt: 1, updatedAt: 2 };
const TAB = "load-tab";
const text = { id: "t1", type: "text", name: "Title" };
const onePage = (id: string) => ({ pages: [{ id, layers: [] }] });

const openTab = () => {
  useTabsStore.setState({
    tabs: [makePageTab("home", "gallery"), makeProjectTab(TAB, "p1", "Poster")],
    activeTabId: TAB,
    closedTabs: [],
    splits: [],
    previousActiveTabId: null,
    // Only the rules in memory count here.
    savePersistedTabs: async () => undefined,
  });
  const store = editorStoreForTab(TAB);
  // The editor marks the store as it starts to load
  markEditorStoreLoaded(TAB);
  return store;
};
const closedSnapshot = () => {
  const [closed] = useTabsStore.getState().closedTabs;
  return closed?.kind === "project" ? closed.snapshot : undefined;
};

afterEach(() => {
  disposeEditorStore(TAB);
  fake.reset();
});

describe("opening a project", () => {
  test("a saved project fills the editor", async () => {
    fake.writeText(LAYERS, JSON.stringify([text]));
    const store = openTab();
    await loadEditorProject(store, project);
    expect(holdsProject(store)).toBe(true);
    expect(store.getState().layers.map((l) => l.id)).toEqual(["t1"]);
  });

  test("the guides come back with it, and older files have none", async () => {
    const userGuides = { h: [120], v: [40, 300] };
    fake.writeText(
      LAYERS,
      JSON.stringify({ schemaVersion: 1, layers: [text], userGuides })
    );
    const store = openTab();
    await loadEditorProject(store, project);
    expect(store.getState().userGuides).toEqual(userGuides);
    fake.writeText(LAYERS, JSON.stringify([text]));
    await loadEditorProject(store, project);
    expect(store.getState().userGuides).toEqual({ h: [], v: [] });
  });

  // Regression: undo took the picture away and left an empty canvas
  test("a plain picture opens with nothing to undo", async () => {
    fake.writeText(`${APP_DATA_DIR}/thumbnails/p1/full.webp`, "800x600");
    const store = openTab();
    await loadEditorProject(store, project);
    const { canUndo, canvasWidth, historyIndex, layers } = store.getState();
    expect(canvasWidth).toBe(800);
    expect(layers.some((l) => l.type === "image")).toBe(true);
    expect(canUndo()).toBe(false);
    expect(historyIndex).toBe(-1);
  });

  test("a damaged file is refused, not opened as a flat picture", async () => {
    fake.writeText(LAYERS, '{"schemaVersion":1,"layers":[{"id":"t');
    fake.writeText(`${APP_DATA_DIR}/thumbnails/p1/full.webp`, "800x600");
    const store = openTab();
    await expect(loadEditorProject(store, project)).rejects.toThrow();
    expect(holdsProject(store)).toBe(false);
  });

  test("a tab closed while it still loads does not reopen as an empty canvas", async () => {
    fake.writeText(LAYERS, JSON.stringify([text]));
    const loading = loadEditorProject(openTab(), project);
    useTabsStore.getState().closeTab(TAB);
    await loading;
    // No snapshot: the reopened tab reads the project from disk again.
    expect(closedSnapshot()).toBeNull();
  });

  test("a tab closed after loading keeps its work", async () => {
    fake.writeText(LAYERS, JSON.stringify([text]));
    await loadEditorProject(openTab(), project);
    useTabsStore.getState().closeTab(TAB);
    expect(closedSnapshot()?.layers.map((l) => l.id)).toEqual(["t1"]);
  });
});

describe("replacing the pages", () => {
  test("is one undoable step in an open project", async () => {
    fake.writeText(LAYERS, JSON.stringify([{ id: "saved", layers: [] }]));
    const store = openTab();
    await loadEditorProject(store, project);
    replacePages(store, onePage("earlier"), "Restore revision");
    expect(store.getState().pages[0].id).toBe("earlier");
    store.getState().undo();
    expect(store.getState().pages[0].id).toBe("saved");
  });

  test("brings the canvas size of the pages, and undo the one from before", async () => {
    fake.writeText(LAYERS, JSON.stringify([{ id: "saved", layers: [] }]));
    const store = openTab();
    await loadEditorProject(store, {
      ...project,
      canvasWidth: 1920,
      canvasHeight: 1080,
    });
    const now = () => {
      const { canvasHeight, canvasWidth, pages } = store.getState();
      return [pages[0].id, canvasWidth, canvasHeight];
    };
    replacePages(
      store,
      { ...onePage("earlier"), canvasWidth: 1080, canvasHeight: 1350 },
      "Restore revision"
    );
    expect(now()).toEqual(["earlier", 1080, 1350]);
    store.getState().undo();
    expect(now()).toEqual(["saved", 1920, 1080]);
    store.getState().redo();
    expect(now()).toEqual(["earlier", 1080, 1350]);
  });

  test("pages without a canvas size, from 2.0.24, come on the canvas as it is", async () => {
    fake.writeText(LAYERS, JSON.stringify([{ id: "saved", layers: [] }]));
    const store = openTab();
    await loadEditorProject(store, {
      ...project,
      canvasWidth: 1920,
      canvasHeight: 1080,
    });
    replacePages(store, onePage("earlier"), "Restore revision");
    expect(store.getState().canvasWidth).toBe(1920);
    expect(store.getState().canvasHeight).toBe(1080);
  });

  test("brings back a project that could not be read, with no way back to the empty canvas", async () => {
    fake.writeText(LAYERS, "{");
    const store = openTab();
    await loadEditorProject(store, project).catch(() => undefined);
    replacePages(store, onePage("earlier"), "Restore revision");
    expect(holdsProject(store)).toBe(true);
    expect(store.getState().canUndo()).toBe(false);
    // Unsaved, so the tab shows its dot and asks before it closes.
    expect(store.getState().historyIndex).not.toBe(-1);
  });
});
