import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  projectOf,
  videoOf,
} from "@/studio/presets/edit-style/__tests__/samples";
import { buildEditStyle } from "@/studio/presets/edit-style/build";
import { installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";

// The toast library adds its CSS when it loads if a document exists, so it
// loads before the browser fakes; the sounds ask the window for its theme.
const { toast } = await import("@yusufceng1z/ding-react");
installFakeBrowser();
const fake = await installFakeTauri();
const { useAppSettingsStore } = await import("@/stores/use-app-settings-store");
const { registerOpenEditor } = await import("@/studio/lib/open-editors");
const { createVideoEditorStore } = await import(
  "@/studio/stores/video-editor-store"
);
const { useEditStylesStore } = await import(
  "@/studio/presets/edit-style/edit-style-store"
);
const { applyDefaultStyle } = await import(
  "@/studio/presets/edit-style/default-style"
);

const SAVED_AT = "2027-01-02T00:00:00Z";

const openVideo = () => {
  const project = projectOf("New video");
  const editor = createVideoEditorStore({
    projectDir: "/rec/new",
    project,
    cursorTrack: null,
    media: {
      display: "display",
      camera: null,
      microphone: null,
      systemAudio: null,
    },
    saveFn: (_dir, saved) => Promise.resolve(saved),
    autosaveDelayMs: 60_000,
  });
  return { editor, project };
};

let close: () => void = () => undefined;

beforeEach(() => {
  fake.reset();
  useAppSettingsStore.setState({ defaultEditStyleId: "mine" });
  useEditStylesStore.setState({
    presets: [
      {
        id: "mine",
        name: "Mine",
        createdAt: SAVED_AT,
        updatedAt: SAVED_AT,
        // Only the layout: the other parts listen to the sound.
        value: {
          ...buildEditStyle("liked", [videoOf("a")]),
          pace: null,
          captions: null,
          titles: null,
        },
      },
    ],
    loaded: true,
    lock: null,
  });
});

afterEach(() => {
  close();
  useAppSettingsStore.setState({ defaultEditStyleId: null });
  useEditStylesStore.setState({ presets: [], loaded: false, lock: null });
  // The next test file must not find the messages of these tests.
  toast.dismiss(undefined, { immediate: true });
});

test("a new video gets the style when it opens, as one undo step", async () => {
  const { editor, project } = openVideo();
  const applied = applyDefaultStyle(project.id);
  close = registerOpenEditor(project.id, editor);
  await applied;
  expect(editor.getState().edit.frame.aspect).toBe("9:16");
  editor.getState().undo();
  expect(editor.getState().edit).toEqual(project.edit);
  expect(editor.getState().canUndo).toBe(false);
});

test("nothing happens without a default style, or when it was deleted", async () => {
  const { editor, project } = openVideo();
  close = registerOpenEditor(project.id, editor);
  useAppSettingsStore.setState({ defaultEditStyleId: null });
  await applyDefaultStyle(project.id);
  useAppSettingsStore.setState({ defaultEditStyleId: "gone" });
  await applyDefaultStyle(project.id);
  expect(editor.getState().edit).toEqual(project.edit);
});
