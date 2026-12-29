import { beforeEach, describe, expect, test } from "bun:test";
import { createImageHandlers } from "@/lib/agent-tools/image";
import type {
  ImageSource,
  ImageToolHost,
  RenderRequest,
} from "@/lib/agent-tools/image-host";
import { screenshotSize } from "@/lib/agent-tools/layer-info";
import type {
  ToolArgs,
  ToolHandlerTable,
  ToolOutcome,
} from "@/lib/agent-tools/types";
import { createEditorStore, type EditorStore } from "@/stores/use-editor-store";

// A fresh store per test, as each image tab gets its own
let editorStore: EditorStore = createEditorStore();

interface HostLog {
  exports: string[];
  loads: ImageSource[];
  renders: RenderRequest[];
}

const makeHost = (
  log: HostLog,
  activeId: string | null = "project-1"
): ImageToolHost => ({
  editor: () => editorStore.getState(),
  listProjects: () => [
    {
      id: "project-1",
      name: "First",
      createdAt: 1,
      updatedAt: 2,
      canvasWidth: 1280,
      canvasHeight: 720,
    },
  ],
  activeProject: () => (activeId ? { id: activeId, name: "First" } : null),
  openProject: (projectId) => projectId === "project-1",
  createProject: () => Promise.resolve("project-2"),
  saveActiveProject: () => Promise.resolve("project-1"),
  navigate: () => undefined,
  loadImage: (source) => {
    log.loads.push(source);
    return Promise.resolve({
      dataUrl: "data:image/png;base64,AAAA",
      width: 400,
      height: 200,
    });
  },
  render: (request) => {
    log.renders.push(request);
    return Promise.resolve({
      base64: "AAAA",
      mimeType: request.format === "png" ? "image/png" : "image/jpeg",
      width: request.outputWidth,
      height: request.outputHeight,
    });
  },
  writeExport: (_image, fileName) => {
    log.exports.push(fileName);
    return Promise.resolve({ path: `/exports/${fileName}.png`, bytes: 3 });
  },
});

const structured = (outcome: ToolOutcome): Record<string, unknown> =>
  outcome.structuredContent ?? {};

let log: HostLog;
let tools: ToolHandlerTable;

const call = (name: string, args: ToolArgs = {}): Promise<ToolOutcome> =>
  Promise.resolve(tools[name](args));

const layerIds = (): string[] =>
  editorStore.getState().layers.map((layer) => layer.id);

beforeEach(() => {
  editorStore = createEditorStore();
  editorStore.setState({
    pages: [{ id: "page-1", layers: [] }],
    activePageIndex: 0,
    layers: [],
    activeLayerIds: [],
    historyPast: [],
    historyFuture: [],
    historyIndex: -1,
    canvasWidth: 1280,
    canvasHeight: 720,
  });
  log = { exports: [], loads: [], renders: [] };
  tools = createImageHandlers(makeHost(log));
});

describe("image tools", () => {
  test("add_text_layer returns the new id and applies the properties in one undo step", async () => {
    const outcome = await call("backstage_add_text_layer", {
      text: "Hello",
      x: 40,
      y: 50,
      fontSize: 96,
      fill: "#ff0000",
      letterSpacing: 2,
    });
    expect(outcome.isError).toBe(false);
    const id = structured(outcome).layerId as string;
    expect(layerIds()).toEqual([id]);
    const layer = editorStore.getState().layers[0];
    expect(layer.type).toBe("text");
    expect(layer.x).toBe(40);
    expect(layer.type === "text" && layer.fontSize).toBe(96);
    expect(layer.type === "text" && layer.letterSpacing).toBe(2);

    await call("backstage_undo");
    expect(layerIds()).toEqual([]);
  });

  test("ids come from the store, also when another layer is on top", async () => {
    const first = structured(
      await call("backstage_add_shape_layer", { shapeType: "rect" })
    ).layerId as string;
    const second = structured(
      await call("backstage_add_shape_layer", {
        shapeType: "star",
        starPoints: 7,
        width: 300,
      })
    ).layerId as string;
    expect(first).not.toBe(second);
    expect(layerIds()).toEqual([first, second]);
    const star = editorStore.getState().layers[1];
    expect(star.type === "shape" && star.starPoints).toBe(7);
    expect(star.type === "shape" && star.width).toBe(300);
  });

  test("update_layer refuses properties of another layer type and unknown ones", async () => {
    const id = structured(
      await call("backstage_add_shape_layer", { shapeType: "rect" })
    ).layerId as string;

    const wrongType = await call("backstage_update_layer", {
      layerId: id,
      updates: { fontSize: 20 },
    });
    expect(wrongType.isError).toBe(true);

    const identity = await call("backstage_update_layer", {
      layerId: id,
      updates: { id: "other", type: "text" },
    });
    expect(identity.isError).toBe(true);
    expect(editorStore.getState().layers[0].id).toBe(id);
    expect(editorStore.getState().layers[0].type).toBe("shape");

    const empty = await call("backstage_update_layer", {
      layerId: id,
      updates: {},
    });
    expect(empty.isError).toBe(true);
  });

  test("update_layer changes the layer and is one undo step", async () => {
    const id = structured(
      await call("backstage_add_shape_layer", { shapeType: "rect" })
    ).layerId as string;
    const before = editorStore.getState().historyPast.length;
    const outcome = await call("backstage_update_layer", {
      layerId: id,
      updates: { fill: "#00ff00", x: 5 },
    });
    expect(outcome.isError).toBe(false);
    const changed = editorStore.getState().layers[0];
    expect(changed.type === "shape" && changed.fill).toBe("#00ff00");
    expect(editorStore.getState().historyPast.length).toBe(before + 1);

    await call("backstage_undo");
    const restored = editorStore.getState().layers[0];
    expect(restored.type === "shape" && restored.fill).not.toBe("#00ff00");
  });

  test("a failed call says so with isError", async () => {
    const missing = await call("backstage_remove_layer", { layerId: "nope" });
    expect(missing.isError).toBe(true);
    expect(missing.structuredContent).toBeUndefined();
    const nothing = await call("backstage_undo");
    expect(nothing.isError).toBe(true);
    const unknownProject = await call("backstage_open_project", {
      projectId: "zzz",
    });
    expect(unknownProject.isError).toBe(true);
  });

  test("duplicate_layer returns the id of the copy", async () => {
    const id = structured(await call("backstage_add_text_layer", { text: "A" }))
      .layerId as string;
    const outcome = await call("backstage_duplicate_layer", { layerId: id });
    const copyId = structured(outcome).layerId as string;
    expect(copyId).not.toBe(id);
    expect(layerIds()).toContain(copyId);
    expect(layerIds().length).toBe(2);
  });

  test("get_editor_state reports bounds for every layer", async () => {
    await call("backstage_add_text_layer", { text: "Title", width: 500 });
    await call("backstage_add_shape_layer", {
      shapeType: "rect",
      x: 10,
      y: 20,
      width: 100,
      height: 50,
      rotation: 15,
    });
    const state = structured(await call("backstage_get_editor_state"));
    const layers = state.layers as Record<string, unknown>[];
    expect(layers.length).toBe(2);
    const textBounds = layers[0].bounds as Record<string, unknown>;
    expect(textBounds.width).toBe(500);
    expect(textBounds.height as number).toBeGreaterThan(0);
    expect(textBounds.approximate).toBe(true);
    expect(layers[1].bounds).toEqual({
      x: 10,
      y: 20,
      width: 100,
      height: 50,
      rotation: 15,
    });
    expect(layers[1].strokeWidth).toBeDefined();
    expect(layers[1].cornerRadius).toBeDefined();
  });

  test("projectId must be the active project", async () => {
    const refused = await call("backstage_add_text_layer", {
      text: "X",
      projectId: "another",
    });
    expect(refused.isError).toBe(true);
    expect(layerIds()).toEqual([]);
    const accepted = await call("backstage_add_text_layer", {
      text: "X",
      projectId: "project-1",
    });
    expect(accepted.isError).toBe(false);

    const noProject = createImageHandlers(makeHost(log, null));
    const closed = await noProject.backstage_save_project({});
    expect(closed.isError).toBe(true);
  });

  test("add_image_layer takes exactly one source and keeps the aspect ratio", async () => {
    const none = await call("backstage_add_image_layer", { source: {} });
    expect(none.isError).toBe(true);
    const two = await call("backstage_add_image_layer", {
      source: { path: "C:/a.png", url: "https://example.com/a.png" },
    });
    expect(two.isError).toBe(true);
    const noMime = await call("backstage_add_image_layer", {
      source: { base64: "AAAA" },
    });
    expect(noMime.isError).toBe(true);
    const badScheme = await call("backstage_add_image_layer", {
      source: { url: "file:///etc/passwd" },
    });
    expect(badScheme.isError).toBe(true);
    expect(log.loads).toEqual([]);

    const outcome = await call("backstage_add_image_layer", {
      source: { url: "https://example.com/a.png" },
      width: 100,
      x: 7,
    });
    expect(outcome.isError).toBe(false);
    expect(log.loads).toEqual([
      { kind: "url", url: "https://example.com/a.png" },
    ]);
    const layer = editorStore.getState().layers[0];
    expect(layer.type === "image" && layer.width).toBe(100);
    expect(layer.type === "image" && layer.height).toBe(50);
    expect(layer.x).toBe(7);
  });

  test("set_background_color makes one background and then reuses it", async () => {
    await call("backstage_add_text_layer", { text: "On top" });
    const first = structured(
      await call("backstage_set_background_color", { color: "#101820" })
    );
    expect(first.created).toBe(true);
    const state = editorStore.getState();
    expect(state.layers[0].id).toBe(first.layerId as string);
    expect(state.layers.length).toBe(2);

    const second = structured(
      await call("backstage_set_background_color", { color: "#ffffff" })
    );
    expect(second.created).toBe(false);
    expect(second.layerId).toBe(first.layerId);
    const bottom = editorStore.getState().layers[0];
    expect(bottom.type === "shape" && bottom.fill).toBe("#ffffff");
    expect(editorStore.getState().layers.length).toBe(2);
  });

  test("screenshot_canvas returns a small image block and the mapping to canvas pixels", async () => {
    const id = structured(
      await call("backstage_add_shape_layer", { shapeType: "rect" })
    ).layerId as string;
    const outcome = await call("backstage_screenshot_canvas", {
      maxEdge: 512,
      showLayerBounds: true,
    });
    expect(outcome.isError).toBe(false);
    expect(outcome.content[0].type).toBe("image");
    const facts = structured(outcome);
    expect(facts.imageWidth).toBe(512);
    expect(facts.imageHeight).toBe(288);
    expect(facts.scale).toBe(0.4);
    const boxes = facts.boxes as { label: string; layerId: string }[];
    expect(boxes).toEqual([
      expect.objectContaining({ label: "1", layerId: id }),
    ]);
    expect(log.renders[0].format).toBe("jpeg");
    expect(log.renders[0].boxes?.length).toBe(1);

    const missingPage = await call("backstage_screenshot_canvas", {
      pageIndex: 5,
    });
    expect(missingPage.isError).toBe(true);
  });

  test("the long edge of a screenshot never passes 1568 and small canvases are not enlarged", () => {
    expect(screenshotSize(3840, 2160, 99_999)).toEqual({
      width: 1568,
      height: 882,
      scale: 1568 / 3840,
    });
    expect(screenshotSize(1080, 1920, 1568).height).toBe(1568);
    expect(screenshotSize(200, 100, 1024)).toEqual({
      width: 200,
      height: 100,
      scale: 1,
    });
    expect(screenshotSize(1280, 720, 1).width).toBe(256);
  });

  test("export_canvas writes a file and returns its path, not the pixels", async () => {
    const outcome = await call("backstage_export_canvas", {
      fileName: "cover",
    });
    expect(outcome.isError).toBe(false);
    expect(log.exports).toEqual(["cover"]);
    expect(log.renders[0].format).toBe("png");
    expect(log.renders[0].outputWidth).toBe(1280);
    const facts = structured(outcome);
    expect(facts.path).toBe("/exports/cover.png");
    expect(facts.base64).toBeUndefined();
    expect(outcome.content.every((block) => block.type === "text")).toBe(true);
  });
});
