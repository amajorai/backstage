import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";

// A video tab saves itself and closes without a question. Only when that
// save fails does closing it ask, and the answer can keep the tab.

await installFakeTauri();
const {
  discardAndClose,
  keepTabsOpen,
  requestCloseOtherTabs,
  requestCloseTab,
  useCloseQuestion,
} = await import("@/stores/tab-close");
const { makePageTab, makeProjectTab, makeVideoTab } = await import(
  "@/stores/tab-descriptors"
);
const { useTabsStore } = await import("@/stores/use-tabs-store");
const { useLiveHistoryIndexes } = await import(
  "@/stores/editor-store-registry"
);
const { registerOpenEditor } = await import("@/studio/lib/open-editors");
const { setup } = await import(
  "@/studio/stores/__tests__/video-editor-store-fixtures"
);

const initialTabs = useTabsStore.getState();
const cleanups: (() => void)[] = [];

const openIds = () => useTabsStore.getState().tabs.map((tab) => tab.id);
const question = () => {
  const state = useCloseQuestion.getState();
  return state.open ? state.question : null;
};

/** The open video of a tab, whose disk can be full. */
const openVideo = (projectId: string) => {
  const disk = { full: false, hangs: false };
  const { store, saves } = setup({
    gate: () => {
      if (disk.hangs) {
        return new Promise(() => undefined);
      }
      return disk.full
        ? Promise.reject(new Error("The disk is full."))
        : Promise.resolve();
    },
  });
  cleanups.push(registerOpenEditor(projectId, store), () => {
    disk.full = false;
    disk.hangs = false;
    store.getState().dispose({ save: false });
  });
  return { store, saves, disk };
};

const video = (id: string) =>
  makeVideoTab(id, {
    projectId: `project-${id}`,
    projectDir: `/rec/${id}`,
    name: `Video ${id}`,
  });

beforeEach(() => {
  useTabsStore.setState({
    tabs: [
      makePageTab("home", "gallery"),
      video("v1"),
      video("v2"),
      makeProjectTab("image", "thumb", "Image"),
    ],
    activeTabId: "v1",
    closedTabs: [],
    splits: [],
    previousActiveTabId: null,
    savePersistedTabs: async () => undefined,
  });
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup();
  }
  keepTabsOpen();
  useCloseQuestion.setState({ question: null });
  useLiveHistoryIndexes.setState({}, true);
  useTabsStore.setState(initialTabs, true);
});

describe("closing a video tab", () => {
  test("closes at once when everything is saved", () => {
    openVideo("project-v1");
    requestCloseTab("v1");
    expect(openIds()).not.toContain("v1");
    expect(question()).toBeNull();
  });

  test("saves a change that can be saved, without a question", async () => {
    const { store, saves } = openVideo("project-v1");
    store.getState().updateFrame({ padding: 0.2 });
    await requestCloseTab("v1");
    expect(saves).toHaveLength(1);
    expect(saves[0].project.edit.frame.padding).toBe(0.2);
    expect(openIds()).not.toContain("v1");
    expect(question()).toBeNull();
  });

  test("a change made during that save is saved too", async () => {
    const { store, saves } = openVideo("project-v1");
    store.getState().updateFrame({ padding: 0.2 });
    const closing = requestCloseTab("v1");
    store.getState().updateFrame({ padding: 0.25 });
    await closing;
    expect(saves.at(-1)?.project.edit.frame.padding).toBe(0.25);
    expect(store.getState().dirty).toBe(false);
    expect(openIds()).not.toContain("v1");
  });

  test("asks when the save fails, and the tab stays meanwhile", async () => {
    const { store, disk } = openVideo("project-v1");
    disk.full = true;
    store.getState().updateFrame({ padding: 0.2 });
    await requestCloseTab("v1");
    expect(openIds()).toContain("v1");
    expect(question()).toEqual({
      title: '"Video v1" Could Not Be Saved',
      description:
        "The disk is full. Keep it open to try again, or close it and lose the last changes.",
      keepLabel: "Keep Open",
      discardLabel: "Close Without Saving",
    });
  });

  test("Keep Open keeps the editor, which saves again once it can", async () => {
    const { store, saves, disk } = openVideo("project-v1");
    disk.full = true;
    store.getState().updateFrame({ padding: 0.2 });
    await requestCloseTab("v1");
    keepTabsOpen();
    expect(openIds()).toContain("v1");
    expect(store.getState().edit.frame.padding).toBe(0.2);
    disk.full = false;
    await requestCloseTab("v1");
    expect(saves.at(-1)?.project.edit.frame.padding).toBe(0.2);
    expect(openIds()).not.toContain("v1");
    expect(question()).toBeNull();
  });

  test("Close Without Saving closes it and writes nothing more", async () => {
    const { store, saves, disk } = openVideo("project-v1");
    disk.full = true;
    store.getState().updateFrame({ padding: 0.2 });
    await requestCloseTab("v1");
    const tries = saves.length;
    disk.full = false;
    discardAndClose();
    // What the unmount of the editor does.
    await store.getState().dispose();
    expect(openIds()).not.toContain("v1");
    expect(question()).toBeNull();
    expect(saves).toHaveLength(tries);
  });

  test("asks when the disk hangs instead of waiting for ever", async () => {
    const { store, disk } = openVideo("project-v1");
    disk.hangs = true;
    store.getState().updateFrame({ padding: 0.2 });
    await requestCloseTab("v1", 5);
    expect(openIds()).toContain("v1");
    expect(question()?.description).toStartWith("Saving is taking too long.");
    discardAndClose();
    expect(openIds()).not.toContain("v1");
  });

  test("a video that never loaded closes at once", () => {
    requestCloseTab("v2");
    expect(openIds()).not.toContain("v2");
  });
});

describe("closing the other tabs", () => {
  test("saves the videos and closes them all", async () => {
    const { store, saves } = openVideo("project-v1");
    store.getState().updateFrame({ padding: 0.2 });
    await requestCloseOtherTabs("home");
    expect(saves).toHaveLength(1);
    expect(openIds()).toEqual(["home"]);
  });

  test("asks once for every video that could not be saved", async () => {
    const first = openVideo("project-v1");
    const second = openVideo("project-v2");
    for (const { store, disk } of [first, second]) {
      disk.full = true;
      store.getState().updateFrame({ padding: 0.2 });
    }
    useLiveHistoryIndexes.setState({ image: 3 });
    await requestCloseOtherTabs("home");
    expect(openIds()).toHaveLength(4);
    expect(question()?.title).toBe("2 Videos Could Not Be Saved");
    expect(question()?.description).toContain("open images");
    discardAndClose();
    expect(openIds()).toEqual(["home"]);
  });

  test("a tab opened during the save stays open", async () => {
    const { store } = openVideo("project-v1");
    store.getState().updateFrame({ padding: 0.2 });
    const closing = requestCloseOtherTabs("home");
    useTabsStore.setState((state) => ({ tabs: [...state.tabs, video("v3")] }));
    await closing;
    expect(openIds()).toEqual(["home", "v3"]);
  });
});

describe("closing an image tab", () => {
  test("closes at once without changes", () => {
    requestCloseTab("image");
    expect(openIds()).not.toContain("image");
  });

  test("asks at once with changes, and Discard closes it", () => {
    useLiveHistoryIndexes.setState({ image: 3 });
    requestCloseTab("image");
    expect(openIds()).toContain("image");
    expect(question()).toEqual({
      title: "Unsaved Changes",
      description:
        "You have unsaved changes. Discard them and continue, or cancel to go back and save first.",
      keepLabel: "Cancel",
      discardLabel: "Discard",
    });
    discardAndClose();
    expect(openIds()).not.toContain("image");
  });

  test("Cancel keeps it", () => {
    useLiveHistoryIndexes.setState({ image: 3 });
    requestCloseTab("image");
    keepTabsOpen();
    expect(openIds()).toContain("image");
    expect(question()).toBeNull();
  });
});
