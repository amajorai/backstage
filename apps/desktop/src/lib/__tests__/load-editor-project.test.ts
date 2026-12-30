import { afterEach, describe, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";

const fake = await installFakeTauri();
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
const onePage = (id: string) => [{ id, layers: [] }];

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
