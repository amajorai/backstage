import { afterEach, beforeEach, expect, test } from "bun:test";
import { installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";

// A video import counts as running work, so "Restart to update" waits for it.

// The toast library adds its CSS when it loads if a document exists, so it
// loads before the browser fakes.
const { toast } = await import("@yusufceng1z/ding-react");
// The sounds read the app settings, which ask the window for its theme.
installFakeBrowser();
const fake = await installFakeTauri();
const { runningJob } = await import("@/lib/updates/running-jobs");
const { useRecordingsStore } = await import("@/stores/use-recordings-store");
const { useTabsStore } = await import("@/stores/use-tabs-store");
const { importDroppedVideos } = await import("@/studio/studio-actions");

const PROJECT_DIR = `${APP_DATA_DIR}/recordings/imp1`;

const initialTabs = useTabsStore.getState();
const initialRecordings = useRecordingsStore.getState();
const clip = () => new File(["video"], "clip.mp4", { type: "video/mp4" });

/** What was running while Rust made the project. */
let during: string | null = null;

beforeEach(() => {
  fake.reset();
  fake.dirs.add(`${APP_DATA_DIR}/recordings`);
  fake.dirs.add(PROJECT_DIR);
  fake.commands.set("studio_ffmpeg_status", () => ({ state: "ready" }));
  during = null;
  // The library entry is not what is tested here.
  useRecordingsStore.setState({
    addProject: () => Promise.reject(new Error("not listed")),
  });
  useTabsStore.setState({ savePersistedTabs: async () => undefined });
});

afterEach(() => {
  useTabsStore.setState(initialTabs, true);
  useRecordingsStore.setState(initialRecordings, true);
  // The next test file must not find the messages of these imports.
  toast.dismiss(undefined, { immediate: true });
});

test("a video import is a running job until its project is there", async () => {
  fake.commands.set("studio_import_video", () => {
    during = runningJob();
    return {
      projectId: "imp1",
      projectDir: PROJECT_DIR,
      display: {
        path: "display.mp4",
        width: 1280,
        height: 720,
        fps: 30,
        durationMs: 5000,
        offsetMs: 0,
      },
      capture: {
        mode: "screen",
        rect: { x: 0, y: 0, width: 1280, height: 720 },
        scaleFactor: 1,
      },
    };
  });
  await importDroppedVideos([clip()]);
  expect(during).toBe("A video import");
  expect(runningJob()).toBeNull();
  expect(fake.files.has(`${PROJECT_DIR}/project.json`)).toBe(true);
});

test("an import that fails is not running any more", async () => {
  fake.commands.set("studio_import_video", () => {
    during = runningJob();
    throw new Error("That file has no video in it.");
  });
  await importDroppedVideos([clip()]);
  expect(during).toBe("A video import");
  expect(runningJob()).toBeNull();
});
