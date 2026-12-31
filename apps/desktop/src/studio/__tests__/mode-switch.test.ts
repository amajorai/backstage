import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";

// The Image and Timeline switches. A video whose last changes cannot be
// written keeps its tab, its editor and its files, whichever way it goes.

// The sounds read the app settings, which ask the window for its theme.
installFakeBrowser();
const fake = await installFakeTauri();
const { useRecordingsStore } = await import("@/stores/use-recordings-store");
const { keepTabsOpen, useCloseQuestion } = await import("@/stores/tab-close");
const { useTabsStore } = await import("@/stores/use-tabs-store");
const { makePageTab, makeProjectTab, makeVideoTab } = await import(
  "@/stores/tab-descriptors"
);
const { registerOpenEditor } = await import("@/studio/lib/open-editors");
const { openDesignOnTimeline } = await import("@/studio/lib/design-timeline");
const { runModeSwitch } = await import("@/studio/studio-actions");
const { createVideoEditorStore } = await import(
  "@/studio/stores/video-editor-store"
);
const { makeProject } = await import(
  "@/studio/stores/__tests__/video-editor-store-fixtures"
);

const PROJECT_DIR = `${APP_DATA_DIR}/recordings/p1`;
const PROJECT_FILE = `${PROJECT_DIR}/project.json`;
const TRACK_FILE = `${PROJECT_DIR}/display.mp4`;
const NEW_TRACK_DIR = `${APP_DATA_DIR}/recordings/new-track`;
const LINK_FILE = `${APP_DATA_DIR}/thumbnails/design/timeline.json`;

const design = {
  designId: "design",
  name: "Design",
  pages: [],
  width: 1920,
  height: 1080,
};

const initialTabs = useTabsStore.getState();
const initialRecordings = useRecordingsStore.getState();
let unregister: () => void = () => undefined;

const openIds = () => useTabsStore.getState().tabs.map((tab) => tab.id);
const savedPadding = () =>
  JSON.parse(fake.readText(PROJECT_FILE)).edit.frame.padding;
const diskIsFull = () => {
  fake.fsFault = (operation, path) => {
    if (operation === "writeFile" && path.startsWith(PROJECT_FILE)) {
      throw new Error("The disk is full.");
    }
  };
};

/** The open editor of the video, with an edit that is not on disk yet. */
const editVideo = () => {
  const editor = createVideoEditorStore({
    projectDir: PROJECT_DIR,
    project: { ...makeProject(), designId: "design" },
    cursorTrack: null,
    media: {
      display: "asset://display.mp4",
      camera: null,
      microphone: null,
      systemAudio: null,
    },
    autosaveDelayMs: 1_000_000_000,
  });
  unregister = registerOpenEditor("p1", editor);
  editor.getState().updateFrame({ padding: 0.21 });
  return editor;
};

beforeEach(() => {
  fake.reset();
  for (const dir of [PROJECT_DIR, NEW_TRACK_DIR]) {
    let path = "";
    for (const part of dir.split("/").filter(Boolean)) {
      path += `/${part}`;
      fake.dirs.add(path);
    }
  }
  fake.dirs.add(`${APP_DATA_DIR}/thumbnails`);
  fake.dirs.add(`${APP_DATA_DIR}/thumbnails/design`);
  fake.writeText(
    PROJECT_FILE,
    JSON.stringify({ ...makeProject(), designId: "design" })
  );
  fake.writeText(TRACK_FILE, "old track");
  fake.writeText(`${NEW_TRACK_DIR}/display.mp4`, "new track");
  fake.writeText(
    LINK_FILE,
    JSON.stringify({
      schemaVersion: 1,
      projectId: "p1",
      projectDir: PROJECT_DIR,
      origin: "design",
      designKey: "older pages",
    })
  );
  fake.commands.set("studio_ffmpeg_status", () => ({ state: "ready" }));
  fake.commands.set("studio_import_stills", () => ({
    projectId: "new-track",
    projectDir: NEW_TRACK_DIR,
    display: { ...makeProject().sources.display, durationMs: 15_000 },
  }));
  useRecordingsStore.setState({
    isLoaded: true,
    items: [
      {
        id: "p1",
        name: "Demo",
        projectDir: PROJECT_DIR,
        kind: "imported",
        createdAt: 1,
        updatedAt: 1,
        durationMs: 10_000,
        width: 1920,
        height: 1080,
        posterPath: null,
        deletedAt: null,
      },
    ],
    // The library entry is not what is tested here.
    addProject: () => Promise.reject(new Error("not listed")),
  });
  useTabsStore.setState({
    tabs: [
      makePageTab("home", "gallery"),
      makeVideoTab("video", {
        projectId: "p1",
        projectDir: PROJECT_DIR,
        name: "Demo",
      }),
      makeProjectTab("image", "design", "Design"),
    ],
    activeTabId: "image",
    closedTabs: [],
    splits: [],
    previousActiveTabId: null,
    savePersistedTabs: async () => undefined,
  });
});

afterEach(() => {
  unregister();
  fake.fsFault = null;
  // A question left open would be found by the next test file.
  keepTabsOpen();
  useCloseQuestion.setState({ question: null });
  useTabsStore.setState(initialTabs, true);
  useRecordingsStore.setState(initialRecordings, true);
});

describe("a design with new pages goes to the timeline", () => {
  test("the open video is saved, closed and made again with its edits", async () => {
    editVideo();
    await openDesignOnTimeline(design);
    expect(openIds()).not.toContain("video");
    expect(savedPadding()).toBe(0.21);
    const { display } = JSON.parse(fake.readText(PROJECT_FILE)).sources;
    expect(display.durationMs).toBe(15_000);
    expect(fake.readText(`${PROJECT_DIR}/${display.path}`)).toBe("new track");
    expect(fake.files.has(TRACK_FILE)).toBe(false);
  });

  test("a video that cannot be saved stops it and nothing is replaced", async () => {
    const editor = editVideo();
    const files = [PROJECT_FILE, TRACK_FILE, LINK_FILE];
    const before = files.map((file) => fake.readText(file));
    diskIsFull();
    const error = await openDesignOnTimeline(design).then(
      () => null,
      (reason: unknown) => reason
    );
    expect(openIds()).toContain("video");
    expect(files.map((file) => fake.readText(file))).toEqual(before);
    expect(fake.calls.map(({ command }) => command)).not.toContain(
      "studio_import_stills"
    );
    expect(String(error)).toContain("The disk is full.");
    // The editor still holds the edit and writes it once it can.
    fake.fsFault = null;
    await editor.getState().save();
    expect(savedPadding()).toBe(0.21);
  });
});

describe("a video goes to image mode", () => {
  const openImage = () => {
    useTabsStore.getState().setActiveTab("image");
    return Promise.resolve();
  };
  const turn = () => new Promise((resolve) => setTimeout(resolve, 5));

  beforeEach(() => {
    useTabsStore.getState().setActiveTab("video");
  });

  test("its tab gives way once it is saved", async () => {
    editVideo();
    expect(await runModeSwitch("image", openImage, true)).toBe(true);
    await turn();
    expect(savedPadding()).toBe(0.21);
    expect(openIds()).toEqual(["home", "image"]);
  });

  test("its tab stays when it cannot be saved", async () => {
    editVideo();
    diskIsFull();
    expect(await runModeSwitch("image", openImage, true)).toBe(true);
    await turn();
    expect(openIds()).toContain("video");
    expect(useCloseQuestion.getState().open).toBe(true);
  });
});
