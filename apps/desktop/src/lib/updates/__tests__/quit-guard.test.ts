import { afterAll, afterEach, describe, expect, mock, test } from "bun:test";
import type { Update } from "@tauri-apps/plugin-updater";
import type { EditorStore, ShapeLayer } from "@/stores/use-editor-store";
import type { TabEntry } from "@/stores/use-tabs-store";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";

// A quit first writes the recovery copy of each image tab with unsaved
// changes and saves the videos with an edit that is not on disk, then
// installs a waiting update, and always lets the app end.

const fake = await installFakeTauri();
let active = true;
afterAll(() => {
  active = false;
});

type CloseHandler = (event: { preventDefault: () => void }) => Promise<void>;
/** What listens for a close of the main window; null: nothing does. */
let onClose: CloseHandler | null = null;
const earlierWindow = { ...(await import("@tauri-apps/api/window")) };
const mainWindow = {
  onCloseRequested: (handler: CloseHandler) => {
    onClose = handler;
    return Promise.resolve(() => {
      onClose = null;
    });
  },
};
mock.module("@tauri-apps/api/window", () => ({
  ...earlierWindow,
  getCurrentWindow: () =>
    active ? mainWindow : earlierWindow.getCurrentWindow(),
}));

/** A write to a path with this text in it never ends. */
let hangsAt: string | null = null;
const earlierFs = { ...(await import("@tauri-apps/plugin-fs")) };
mock.module("@tauri-apps/plugin-fs", () => ({
  ...earlierFs,
  writeFile: (path: string, bytes: Uint8Array) =>
    hangsAt && path.includes(hangsAt)
      ? new Promise<void>(() => undefined)
      : earlierFs.writeFile(path, bytes),
}));

const { watchQuitInstall } = await import("@/lib/updates/quit-guard");
const { keepWorking, quitAnyway, useQuitQuestion } = await import(
  "@/lib/updates/quit-question"
);
const { saveOpenWork } = await import("@/lib/updates/quit-recovery");
const { beginJob } = await import("@/lib/updates/running-jobs");
const { resetUpdateRunner } = await import("@/lib/updates/update-runner");
const { useUpdateStore } = await import("@/lib/updates/update-store");
const {
  captureEditorSnapshot,
  disposeEditorStore,
  editorStoreForTab,
  markEditorStoreLoaded,
  openEditorStoreIds,
  setHoldsProject,
} = await import("@/stores/editor-store-registry");
const { makePageTab, makeProjectTab, makeVideoTab } = await import(
  "@/stores/tab-descriptors"
);
const { useTabsStore } = await import("@/stores/use-tabs-store");
const { registerOpenEditor } = await import("@/studio/lib/open-editors");
const { setup: setupVideo } = await import(
  "@/studio/stores/__tests__/video-editor-store-fixtures"
);

const RECOVERY = `${APP_DATA_DIR}/recovery`;
const initialTabs = useTabsStore.getState();
const initialUpdate = useUpdateStore.getState();
let stop: (() => void) | null = null;

const layer = (id: string): ShapeLayer => ({
  id,
  type: "shape",
  shapeType: "rect",
  name: id,
  visible: true,
  locked: false,
  x: 0,
  y: 0,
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

const settle = () => new Promise((resolve) => setTimeout(resolve, 1));

/** The app with these tabs open and a close that really quits. */
const start = async (tabs: TabEntry[], activeTabId: string) => {
  fake.commands.set("studio_close_quits", () => true);
  fake.commands.set("mark_update_quit", () => null);
  fake.commands.set("set_update_installing", () => null);
  useTabsStore.setState({
    tabs: [makePageTab("home", "gallery"), ...tabs],
    activeTabId,
    closedTabs: [],
    splits: [],
    previousActiveTabId: null,
    // Only the rules in memory count here.
    savePersistedTabs: async () => undefined,
  });
  stop = watchQuitInstall();
  await settle();
};

/** The editor of a tab with its saved project in it: one layer, "saved". */
const openEditor = (tabId: string): EditorStore => {
  const store = editorStoreForTab(tabId);
  markEditorStoreLoaded(tabId);
  const layers = [layer("saved")];
  store.setState({ pages: [{ id: "page-1", layers }], layers });
  return store;
};

/** One edit, the way the editor does it: the layer `id` replaces the rest. */
const edit = (store: EditorStore, id: string) => {
  store.getState().pushHistory("Edit");
  const layers = [layer(id)];
  store.setState({ pages: [{ id: "page-1", layers }], layers });
};

/** Closes the window as Tauri does: it ends unless a listener keeps it. */
const closeWindow = async (): Promise<"ended" | "kept"> => {
  await settle();
  let kept = false;
  await onClose?.({
    preventDefault: () => {
      kept = true;
    },
  });
  return kept ? "kept" : "ended";
};

/** The layers in the recovery copy of a project; null without a copy. */
const recovered = (projectId: string): string[] | null => {
  const path = `${RECOVERY}/${projectId}.json`;
  if (!fake.files.has(path)) {
    return null;
  }
  const { pages } = JSON.parse(fake.readText(path));
  return pages[0].layers.map(({ id }: { id: string }) => id);
};

/** A downloaded update that installs without a prompt. */
const updateReady = (install: () => void) =>
  useUpdateStore.setState({
    phase: { status: "ready", version: "1.6.0" },
    installInfo: { kind: "nsisCurrentUser", silent: true },
    available: {
      version: "1.6.0",
      install: () => {
        install();
        return Promise.resolve();
      },
    } as unknown as Update,
  });

afterEach(() => {
  stop?.();
  stop = null;
  onClose = null;
  hangsAt = null;
  for (const tabId of openEditorStoreIds()) {
    disposeEditorStore(tabId);
  }
  resetUpdateRunner();
  useUpdateStore.setState(initialUpdate, true);
  useTabsStore.setState(initialTabs, true);
  fake.reset();
  fake.fsFault = null;
});

describe("quitting with unsaved image edits", () => {
  test("every tab with unsaved changes has its recovery copy before the app ends", async () => {
    await start(
      [makeProjectTab("a", "p1", "Poster"), makeProjectTab("b", "p2", "Card")],
      "a"
    );
    edit(openEditor("a"), "new-a");
    edit(openEditor("b"), "new-b");
    expect(await closeWindow()).toBe("ended");
    expect(recovered("p1")).toEqual(["new-a"]);
    expect(recovered("p2")).toEqual(["new-b"]);
  });

  test("a saved tab writes nothing", async () => {
    await start(
      [makeProjectTab("a", "p1", "Poster"), makeProjectTab("b", "p2", "Card")],
      "a"
    );
    edit(openEditor("a"), "new-a");
    const saved = openEditor("b");
    edit(saved, "new-b");
    useTabsStore.getState().markTabSaved("b", saved.getState().historyIndex);
    await closeWindow();
    expect(recovered("p1")).toEqual(["new-a"]);
    expect(recovered("p2")).toBeNull();
  });

  test("the empty canvas of an unread project keeps its recovery file", async () => {
    await start([makeProjectTab("a", "p1", "Poster")], "a");
    const earlier = '{"schemaVersion":1,"savedAt":5,"pages":[]}';
    fake.writeText(`${RECOVERY}/p1.json`, earlier);
    const store = openEditor("a");
    setHoldsProject(store, false);
    edit(store, "on-the-empty-canvas");
    expect(await closeWindow()).toBe("ended");
    expect(fake.readText(`${RECOVERY}/p1.json`)).toBe(earlier);
  });

  test("a tab whose editor was never shown is kept from its snapshot", async () => {
    const source = openEditor("source");
    edit(source, "new-a");
    const snapshot = captureEditorSnapshot(source.getState(), -1);
    disposeEditorStore("source");
    await start([{ ...makeProjectTab("a", "p1", "Poster"), snapshot }], "home");
    await closeWindow();
    expect(recovered("p1")).toEqual(["new-a"]);
  });

  test("a project open in two tabs keeps the changes of the tab in front", async () => {
    const tabs = ["a", "b", "c"].map((id) => makeProjectTab(id, "p1", id));
    await start(tabs, "b");
    for (const { id } of tabs) {
      edit(openEditor(id), `new-${id}`);
    }
    await closeWindow();
    expect(recovered("p1")).toEqual(["new-b"]);
  });

  test("the copy holds the canvas size, also of a tab that was never shown", async () => {
    const source = openEditor("source");
    source.getState().setCanvasSize(1080, 1350);
    edit(source, "new-b");
    const snapshot = captureEditorSnapshot(source.getState(), -1);
    disposeEditorStore("source");
    await start(
      [
        makeProjectTab("a", "p1", "Poster"),
        { ...makeProjectTab("b", "p2", "Card"), snapshot },
      ],
      "a"
    );
    const store = openEditor("a");
    store.getState().setCanvasSize(1920, 1080);
    await closeWindow();
    const sizeOf = (projectId: string) => {
      const file = JSON.parse(fake.readText(`${RECOVERY}/${projectId}.json`));
      return [file.canvasWidth, file.canvasHeight];
    };
    expect(sizeOf("p1")).toEqual([1920, 1080]);
    expect(sizeOf("p2")).toEqual([1080, 1350]);
  });

  test("the first letter typed in an open text box is already in the copy", async () => {
    await start([makeProjectTab("a", "p1", "Poster")], "a");
    const store = openEditor("a");
    store.getState().addTextLayer("Title");
    const [text] = store.getState().layers.filter((l) => l.type === "text");
    useTabsStore.getState().markTabSaved("a", store.getState().historyIndex);
    await settle();
    expect(onClose).toBeNull();
    store.getState().typeText(text.id, "N");
    await settle();
    expect(onClose).not.toBeNull();
    expect(await closeWindow()).toBe("ended");
    const { pages } = JSON.parse(fake.readText(`${RECOVERY}/p1.json`));
    expect(
      pages[0].layers.find(({ id }: { id: string }) => id === text.id).text
    ).toBe("N");
  });

  test("a close to the tray writes nothing and keeps the window", async () => {
    await start([makeProjectTab("a", "p1", "Poster")], "a");
    edit(openEditor("a"), "new-a");
    fake.commands.set("studio_close_quits", () => false);
    expect(await closeWindow()).toBe("kept");
    expect(recovered("p1")).toBeNull();
  });

  test("a copy that cannot be written does not hold the app open", async () => {
    await start([makeProjectTab("a", "p1", "Poster")], "a");
    edit(openEditor("a"), "new-a");
    fake.fsFault = (operation) => {
      if (operation === "writeFile") {
        throw new Error("disk full");
      }
    };
    expect(await closeWindow()).toBe("ended");
    expect(recovered("p1")).toBeNull();
  });

  test("a write that hangs ends the wait, and the other copy is there", async () => {
    await start(
      [makeProjectTab("a", "p1", "Poster"), makeProjectTab("b", "p2", "Card")],
      "a"
    );
    edit(openEditor("a"), "new-a");
    edit(openEditor("b"), "new-b");
    hangsAt = "p1.json";
    await saveOpenWork(50);
    expect(recovered("p1")).toBeNull();
    expect(recovered("p2")).toEqual(["new-b"]);
  });

  test("the close is only watched while something is unsaved", async () => {
    await start([makeProjectTab("a", "p1", "Poster")], "a");
    const store = openEditor("a");
    await settle();
    expect(onClose).toBeNull();
    edit(store, "new-a");
    await settle();
    expect(onClose).not.toBeNull();
    useTabsStore.getState().markTabSaved("a", store.getState().historyIndex);
    expect(onClose).toBeNull();
  });
});

describe("quitting with a video open", () => {
  const videoTab = makeVideoTab("v", {
    projectId: "p1",
    projectDir: "/rec/p1",
    name: "Demo",
  });
  let close: (() => void) | null = null;
  const openVideo = (gate?: () => Promise<void>) => {
    const video = setupVideo({ gate });
    close = registerOpenEditor("p1", video.store);
    return video;
  };
  afterEach(() => {
    close?.();
    close = null;
  });

  test("an edit made right before the quit is saved", async () => {
    const { store, saves } = openVideo();
    await start([videoTab], "v");
    store.getState().updateFrame({ padding: 0.2 });
    expect(await closeWindow()).toBe("ended");
    expect(saves).toHaveLength(1);
    expect(saves[0].project.edit.frame.padding).toBe(0.2);
    expect(store.getState().dirty).toBe(false);
  });

  test("the quit waits for a save that still runs", async () => {
    let finish: () => void = () => undefined;
    const written = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { store } = openVideo(() => written);
    await start([videoTab], "v");
    store.getState().updateFrame({ padding: 0.2 });
    store.getState().save();
    let ended = false;
    const closing = closeWindow().then(() => {
      ended = true;
    });
    await settle();
    await settle();
    expect(ended).toBe(false);
    finish();
    await closing;
    expect(store.getState().dirty).toBe(false);
  });

  test("a video without a new edit is not written again", async () => {
    const { saves } = openVideo();
    await start([videoTab], "v");
    expect(await closeWindow()).toBe("ended");
    expect(saves).toHaveLength(0);
  });
});

describe("quitting while a job runs", () => {
  let end: () => void = () => undefined;
  const called = (command: string) =>
    fake.calls.filter((call) => call.command === command).length;
  const question = () => useQuitQuestion.getState().job;

  const exporting = async () => {
    await start([], "home");
    fake.commands.set("studio_quit_hold", () => null);
    fake.commands.set("studio_quit", () => null);
    end = beginJob("A video export");
  };

  afterEach(() => {
    end();
    keepWorking();
  });

  test("the app stays open and asks, and keeping it changes nothing", async () => {
    await exporting();
    expect(await closeWindow()).toBe("kept");
    expect(question()).toBe("A video export");
    expect(called("studio_quit_hold")).toBe(1);
    keepWorking();
    expect(question()).toBeNull();
    expect(called("studio_quit")).toBe(0);
    // The next quit asks again
    expect(await closeWindow()).toBe("kept");
  });

  test("Quit anyway ends the app without a second question", async () => {
    await exporting();
    await closeWindow();
    await quitAnyway();
    expect(called("studio_quit")).toBe(1);
    expect(await closeWindow()).toBe("ended");
    expect(question()).toBeNull();
    expect(called("studio_quit_hold")).toBe(1);
  });

  test("after the job a quit asks nothing", async () => {
    await exporting();
    await settle();
    end();
    expect(onClose).toBeNull();
    expect(await closeWindow()).toBe("ended");
  });

  test("a close to the tray asks nothing", async () => {
    await exporting();
    fake.commands.set("studio_close_quits", () => false);
    expect(await closeWindow()).toBe("kept");
    expect(question()).toBeNull();
    expect(called("studio_quit_hold")).toBe(0);
  });

  test("a quit that cannot be called off goes on", async () => {
    await exporting();
    fake.commands.set("studio_quit_hold", () => {
      throw new Error("no window");
    });
    expect(await closeWindow()).toBe("ended");
    expect(question()).toBeNull();
  });
});

describe("quitting while an update waits", () => {
  test("without unsaved work the update installs as before", async () => {
    await start([makeProjectTab("a", "p1", "Poster")], "a");
    openEditor("a");
    let installs = 0;
    updateReady(() => {
      installs++;
    });
    expect(await closeWindow()).toBe("ended");
    expect(installs).toBe(1);
    expect(recovered("p1")).toBeNull();
  });

  test("with unsaved work the copy is written and nothing installs", async () => {
    await start([makeProjectTab("a", "p1", "Poster")], "a");
    edit(openEditor("a"), "new-a");
    let installs = 0;
    updateReady(() => {
      installs++;
    });
    expect(await closeWindow()).toBe("ended");
    expect(recovered("p1")).toEqual(["new-a"]);
    expect(installs).toBe(0);
  });

  test("the copy is on disk before the install starts", async () => {
    await start([makeProjectTab("a", "p1", "Poster")], "a");
    const store = openEditor("a");
    edit(store, "new-a");
    // A save that was still running ends while the copy is written, so
    // nothing is unsaved any more when it is the update's turn.
    fake.fsFault = (operation) => {
      if (operation === "rename") {
        useTabsStore
          .getState()
          .markTabSaved("a", store.getState().historyIndex);
      }
    };
    let atInstall: string[] | null = null;
    updateReady(() => {
      atInstall = recovered("p1");
    });
    expect(await closeWindow()).toBe("ended");
    expect(atInstall as string[] | null).toEqual(["new-a"]);
  });
});
