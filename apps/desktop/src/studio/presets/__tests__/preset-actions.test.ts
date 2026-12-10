import { beforeEach, describe, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { PRESETS_STORE_FILE } = await import(
  "@/lib/presets/create-preset-store"
);
const actions = await import("@/studio/presets/preset-actions");
const images = await import("@/studio/presets/preset-images");
const { useCaptionStylePresetsStore, useLayoutPresetsStore } = await import(
  "@/studio/presets/studio-preset-stores"
);
const { createVideoEditorStore } = await import(
  "@/studio/stores/video-editor-store"
);
const { createDefaultEdit, DEFAULT_CAPTION_SETTINGS } = await import(
  "@/studio/types"
);
const { pickCaptionStyle } = await import("@/studio/presets/caption-style");
const { animatedCaptionStylePresets } = await import(
  "@/studio/presets/built-in-presets"
);

type RecordingProject = import("@/studio/types").RecordingProject;
type VideoEdit = import("@/studio/types").VideoEdit;

const IMAGE_BYTES = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);

const project = (id: string, edit: VideoEdit): RecordingProject => ({
  schemaVersion: 2,
  id,
  name: id,
  createdAt: "2026-12-09T00:00:00Z",
  updatedAt: "2026-12-09T00:00:00Z",
  kind: "recording",
  sources: {
    display: {
      path: "display.mp4",
      width: 1920,
      height: 1080,
      fps: 30,
      durationMs: 10_000,
      offsetMs: 0,
    },
  },
  edit,
  transcripts: [],
});

const editorFor = (dir: string, edit: VideoEdit = createDefaultEdit(10_000)) =>
  createVideoEditorStore({
    projectDir: dir,
    project: project(dir, edit),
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

/** First recording: a 1:1 look on a picture in its own folder. */
const styledEditor = () => {
  const edit = createDefaultEdit(10_000);
  edit.frame = {
    aspect: "1:1",
    background: { type: "image", path: "desk.png", blur: 3 },
    padding: 0.12,
    radius: 0.1,
    shadow: 0.25,
  };
  edit.camera = { ...edit.camera, shape: "square", size: 0.3, show: false };
  edit.cursor = { ...edit.cursor, size: 3, style: "circle" };
  edit.captions = { ...edit.captions, position: "top", size: 0.08 };
  fake.dirs.add("/rec/first");
  fake.files.set("/rec/first/desk.png", IMAGE_BYTES);
  return editorFor("/rec/first", edit);
};

/** As if the app restarted: stores forget everything and read the file again. */
const restart = async () => {
  fake.restart();
  useLayoutPresetsStore.setState({ presets: [], loaded: false, lock: null });
  useCaptionStylePresetsStore.setState({
    presets: [],
    loaded: false,
    lock: null,
  });
  await useLayoutPresetsStore.getState().load();
  await useCaptionStylePresetsStore.getState().load();
};

const layout = (name: string) => {
  const preset = useLayoutPresetsStore
    .getState()
    .presets.find((entry) => entry.name === name);
  if (!preset) {
    throw new Error(`no layout ${name}`);
  }
  return preset;
};

beforeEach(async () => {
  fake.reset();
  fake.dirs.add("/rec");
  fake.dirs.add("/rec/second");
  await restart();
});

describe("layout presets", () => {
  test("a first run lists the built-in layouts and caption styles", () => {
    expect(useLayoutPresetsStore.getState().presets.length).toBe(4);
    expect(useCaptionStylePresetsStore.getState().presets.length).toBe(
      3 + animatedCaptionStylePresets().length
    );
  });

  test("save copies the image, and the preset survives a restart", async () => {
    const saved = await actions.saveLayoutPreset(styledEditor(), "Square desk");
    const { background } = saved.value.frame;
    expect(background.type).toBe("image");
    const imagePath = background.type === "image" ? background.path : "";
    expect(imagePath.startsWith("/app-data/preset-images/")).toBe(true);
    expect(fake.files.get(imagePath)).toEqual(IMAGE_BYTES);

    await restart();
    expect(layout("Square desk").value).toEqual(saved.value);
    const stored = fake.storeFiles.get(PRESETS_STORE_FILE)?.get("videoLayouts");
    expect(stored).toMatchObject({ schemaVersion: 1 });
  });

  test("apply to a second recording is one undo step and brings the image", async () => {
    await actions.saveLayoutPreset(styledEditor(), "Square desk");
    await restart();
    const second = editorFor("/rec/second");
    const before = second.getState().edit;

    const result = await actions.applyLayoutPreset(
      second,
      layout("Square desk")
    );
    expect(result.imageMissing).toBe(false);
    const after = second.getState().edit;
    expect(after.frame.aspect).toBe("1:1");
    expect(after.frame.padding).toBe(0.12);
    expect(after.camera).toMatchObject({
      shape: "square",
      size: 0.3,
      show: false,
    });
    expect(after.cursor).toMatchObject({ size: 3, style: "circle" });
    expect(after.clips).toEqual(before.clips);
    expect(after.captions).toEqual(before.captions);
    const { background } = after.frame;
    expect(background).toMatchObject({ type: "image", blur: 3 });
    const name = background.type === "image" ? background.path : "";
    expect(name.startsWith(images.PROJECT_PRESET_IMAGE_PREFIX)).toBe(true);
    expect(fake.files.get(`/rec/second/${name}`)).toEqual(IMAGE_BYTES);
    expect(second.getState().undoLabel).toBe(actions.APPLY_LAYOUT_LABEL);

    second.getState().undo();
    expect(second.getState().edit.frame).toEqual(before.frame);
    expect(second.getState().edit.camera).toEqual(before.camera);
    expect(second.getState().edit.cursor).toEqual(before.cursor);
    expect(second.getState().canUndo).toBe(false);
  });

  test("a preset whose image is gone applies the rest and keeps the background", async () => {
    const saved = await actions.saveLayoutPreset(styledEditor(), "Square desk");
    const { background } = saved.value.frame;
    fake.files.delete(background.type === "image" ? background.path : "");
    const second = editorFor("/rec/second");
    const own = second.getState().edit.frame.background;

    const result = await actions.applyLayoutPreset(
      second,
      layout("Square desk")
    );
    expect(result.imageMissing).toBe(true);
    expect(second.getState().edit.frame.background).toEqual(own);
    expect(second.getState().edit.frame.aspect).toBe("1:1");
  });

  test("saving with a missing image fails and stores nothing", async () => {
    const editor = styledEditor();
    fake.files.delete("/rec/first/desk.png");
    await expect(actions.saveLayoutPreset(editor, "Broken")).rejects.toThrow(
      images.PresetImageMissingError
    );
    expect(useLayoutPresetsStore.getState().presets.length).toBe(4);
  });

  test("update replaces the look and deletes the old image copy", async () => {
    const editor = styledEditor();
    const saved = await actions.saveLayoutPreset(editor, "Square desk");
    const old = saved.value.frame.background;
    const oldPath = old.type === "image" ? old.path : "";

    editor
      .getState()
      .updateFrame(
        { background: { type: "color", color: "#224466" }, aspect: "16:9" },
        "Background"
      );
    await actions.updateLayoutPreset(editor, saved.id);
    expect(layout("Square desk").value.frame).toMatchObject({
      aspect: "16:9",
      background: { type: "color", color: "#224466" },
    });
    expect(fake.files.has(oldPath)).toBe(false);
  });

  test("rename keeps the look, delete removes the preset and its image", async () => {
    const saved = await actions.saveLayoutPreset(styledEditor(), "Square desk");
    await useLayoutPresetsStore.getState().rename(saved.id, "Desk");
    expect(layout("Desk").value).toEqual(saved.value);

    const { background } = saved.value.frame;
    const imagePath = background.type === "image" ? background.path : "";
    await actions.deleteLayoutPreset(saved.id);
    expect(fake.files.has(imagePath)).toBe(false);
    await restart();
    expect(
      useLayoutPresetsStore.getState().presets.some((p) => p.id === saved.id)
    ).toBe(false);
  });

  test("a built-in layout applies to a fresh recording", async () => {
    const second = editorFor("/rec/second");
    await actions.applyLayoutPreset(second, layout("Vertical short"));
    expect(second.getState().edit.frame.aspect).toBe("9:16");
    expect(second.getState().edit.camera.position).toEqual({ x: 0.5, y: 0.8 });
  });
});

describe("preset images", () => {
  test("only files in the preset images folder are ever deleted", async () => {
    fake.files.set("/rec/first/desk.png", IMAGE_BYTES);
    await images.removePresetImage("/rec/first/desk.png");
    expect(fake.files.has("/rec/first/desk.png")).toBe(true);
  });

  test("an image already in the project is reused, not copied again", async () => {
    const stored = "/app-data/preset-images/abc.jpg";
    fake.dirs.add("/app-data/preset-images");
    fake.files.set(stored, IMAGE_BYTES);
    const name = await images.importPresetImage("/rec/second", stored);
    expect(name).toBe("preset-background-abc.jpg");
    fake.files.delete(stored);
    expect(await images.importPresetImage("/rec/second", stored)).toBe(name);
  });

  test("names and extensions", () => {
    expect(images.imageExtensionOf("C:\\pics\\Photo.JPEG")).toBe("jpeg");
    expect(images.imageExtensionOf("/pics/noext")).toBe("png");
    expect(
      images.isInsideDir(
        "C:\\Data\\preset-images\\a.png",
        "c:/data/preset-images"
      )
    ).toBe(true);
    expect(
      images.isInsideDir(
        "/data/preset-images-other/a.png",
        "/data/preset-images"
      )
    ).toBe(false);
  });
});

describe("caption style presets", () => {
  test("save, restart and apply as one undo step", async () => {
    const saved = await actions.saveCaptionStylePreset(
      styledEditor(),
      "Top big"
    );
    expect(saved.value).toEqual(
      pickCaptionStyle({
        ...DEFAULT_CAPTION_SETTINGS,
        position: "top",
        size: 0.08,
      })
    );
    await restart();
    const preset = useCaptionStylePresetsStore
      .getState()
      .presets.find((entry) => entry.id === saved.id);
    expect(preset?.value).toEqual(saved.value);

    const second = editorFor("/rec/second");
    const before = second.getState().edit.captions;
    if (preset) {
      actions.applyCaptionStylePreset(second, preset);
    }
    expect(second.getState().edit.captions).toEqual({
      ...before,
      position: "top",
      size: 0.08,
    });
    expect(second.getState().undoLabel).toBe(actions.APPLY_CAPTION_STYLE_LABEL);
    second.getState().undo();
    expect(second.getState().edit.captions).toEqual(before);
  });

  test("update and delete", async () => {
    const editor = styledEditor();
    const saved = await actions.saveCaptionStylePreset(editor, "Style");
    editor.getState().applyEdit(
      (edit) => ({
        ...edit,
        captions: { ...edit.captions, maxWordsPerLine: 2 },
      }),
      "Words"
    );
    await actions.updateCaptionStylePreset(editor, saved.id);
    const store = useCaptionStylePresetsStore.getState();
    expect(
      store.presets.find((p) => p.id === saved.id)?.value.maxWordsPerLine
    ).toBe(2);
    await actions.deleteCaptionStylePreset(saved.id);
    expect(
      useCaptionStylePresetsStore
        .getState()
        .presets.some((p) => p.id === saved.id)
    ).toBe(false);
  });
});

describe("caption styles saved before animated captions", () => {
  test("version 1 lists keep their styles and gain the animated ones", async () => {
    const mine = {
      id: "mine",
      name: "Mine",
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
      value: { position: "top", size: 0.06, maxWordsPerLine: 4 },
    };
    fake.storeFiles.set(
      PRESETS_STORE_FILE,
      new Map([["captionStyles", { schemaVersion: 1, presets: [mine] }]])
    );
    await restart();
    const { presets, lock } = useCaptionStylePresetsStore.getState();
    expect(lock).toBeNull();
    expect(presets.map((preset) => preset.id)).toEqual([
      "mine",
      ...animatedCaptionStylePresets().map((preset) => preset.id),
    ]);
    // The old style reads the classic look for everything it did not store.
    expect(presets[0].value).toEqual(
      pickCaptionStyle({
        ...DEFAULT_CAPTION_SETTINGS,
        position: "top",
        size: 0.06,
        maxWordsPerLine: 4,
      })
    );
  });
});
