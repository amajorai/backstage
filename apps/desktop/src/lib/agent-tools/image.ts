// Handlers of the image tools (`src-tauri/tools/image.json`).
//
// The handlers reach the app only through `ImageToolHost`, so they run under
// `bun test` with the real editor store and fakes for the rest. The real host
// is in `app-host.ts`.

import type { Layer, useEditorStore } from "@/stores/use-editor-store";
import {
  checkLayerUpdates,
  describeLayer,
  isFullCanvasRect,
  layerBounds,
  SCREENSHOT_DEFAULT_EDGE,
  screenshotSize,
} from "./layer-info";
import {
  bool,
  errorMessage,
  fail,
  num,
  obj,
  ok,
  okWithImage,
  pick,
  str,
  strList,
  type ToolArgs,
  type ToolHandlerTable,
  type ToolImageMimeType,
  type ToolOutcome,
} from "./types";

export type EditorApi = ReturnType<(typeof useEditorStore)["getState"]>;

export interface ProjectSummary {
  canvasHeight: number;
  canvasWidth: number;
  createdAt: unknown;
  id: string;
  name: string;
  updatedAt: unknown;
}

export interface ActiveProject {
  id: string;
  name: string;
}

export type ImageSource =
  | { kind: "path"; path: string }
  | { kind: "url"; url: string }
  | { kind: "base64"; base64: string; mimeType: string };

export interface LoadedImage {
  dataUrl: string;
  height: number;
  width: number;
}

export interface BoundsBox {
  height: number;
  label: string;
  rotation: number;
  width: number;
  x: number;
  y: number;
}

export interface RenderRequest {
  /** Boxes in canvas pixels, drawn on top with their label. */
  boxes?: BoundsBox[];
  canvasHeight: number;
  canvasWidth: number;
  format: "png" | "jpeg";
  layers: readonly Layer[];
  outputHeight: number;
  outputWidth: number;
  /** JPEG quality, 0 to 1. */
  quality: number;
}

export interface RenderedImage {
  /** Base64 without a `data:` prefix. */
  base64: string;
  height: number;
  mimeType: ToolImageMimeType;
  width: number;
}

export interface WrittenExport {
  bytes: number;
  path: string;
}

/** Everything the image tools need from the app. */
export interface ImageToolHost {
  activeProject: () => ActiveProject | null;
  /** Creates a blank project, opens it, returns its id. */
  createProject: (
    name: string,
    width: number,
    height: number
  ) => Promise<string>;
  editor: () => EditorApi;
  listProjects: () => ProjectSummary[];
  /** Reads an image from one source and measures it. Throws with a reason. */
  loadImage: (source: ImageSource) => Promise<LoadedImage>;
  navigate: (page: string) => void;
  /** False when no project has this id. */
  openProject: (projectId: string) => boolean;
  render: (request: RenderRequest) => Promise<RenderedImage>;
  /** Saves the active project and returns its id. Throws when none is open. */
  saveActiveProject: () => Promise<string>;
  /** Writes into Backstage's export folder; the name is only a hint. */
  writeExport: (
    image: RenderedImage,
    fileName: string
  ) => Promise<WrittenExport>;
}

const DEFAULT_CANVAS_WIDTH = 1280;
const DEFAULT_CANVAS_HEIGHT = 720;
const DEFAULT_JPEG_QUALITY = 0.8;
const MAX_BOXES = 60;
const HTTP_URL = /^https?:\/\//i;

const TEXT_CREATE_KEYS = [
  "x",
  "y",
  "width",
  "rotation",
  "opacity",
  "name",
  "fontSize",
  "fontFamily",
  "fontStyle",
  "fill",
  "stroke",
  "strokeWidth",
  "align",
  "lineHeight",
  "letterSpacing",
  "shadowColor",
  "shadowBlur",
  "shadowOffsetX",
  "shadowOffsetY",
] as const;

const SHAPE_CREATE_KEYS = [
  "x",
  "y",
  "width",
  "height",
  "rotation",
  "opacity",
  "name",
  "fill",
  "stroke",
  "strokeWidth",
  "cornerRadius",
] as const;

const IMAGE_CREATE_KEYS = ["x", "y", "name"] as const;

export const createImageHandlers = (host: ImageToolHost): ToolHandlerTable => {
  const editor = (): EditorApi => host.editor();

  /** An error when `projectId` is given and is not the active project. */
  const wrongProject = (args: ToolArgs): ToolOutcome | null => {
    const wanted = str(args, "projectId");
    if (!wanted) {
      return null;
    }
    const active = host.activeProject();
    if (active?.id === wanted) {
      return null;
    }
    return fail(
      active
        ? `Project ${wanted} is not the active tab (the active project is ${active.id}). Open it with backstage_open_project first.`
        : `Project ${wanted} is not open. Open it with backstage_open_project first.`
    );
  };

  const findLayer = (layerId: string): Layer | undefined =>
    editor().layers.find((layer) => layer.id === layerId);

  /** Runs `action` and returns the layers it added to the active page. */
  const addedBy = (action: () => void): Layer[] => {
    const before = new Set(editor().layers.map((layer) => layer.id));
    action();
    return editor().layers.filter((layer) => !before.has(layer.id));
  };

  const applyUpdates = (
    layerId: string,
    updates: Record<string, unknown>
  ): void => {
    if (Object.keys(updates).length > 0) {
      editor().updateLayer(layerId, updates as Partial<Layer>);
    }
  };

  const describeById = (layerId: string): Record<string, unknown> | null => {
    const { layers } = editor();
    const layer = layers.find((candidate) => candidate.id === layerId);
    return layer ? describeLayer(layer, layers) : null;
  };

  const pageLayers = (
    args: ToolArgs
  ): { layers: readonly Layer[]; pageIndex: number } | ToolOutcome => {
    const state = editor();
    const pageIndex = num(args, "pageIndex");
    if (pageIndex === undefined || pageIndex === state.activePageIndex) {
      return { layers: state.layers, pageIndex: state.activePageIndex };
    }
    const page = state.pages[pageIndex];
    if (!page) {
      return fail(
        `There is no page ${pageIndex}. The project has ${state.pages.length} page(s), counted from 0.`
      );
    }
    return { layers: page.layers, pageIndex };
  };

  const getProjects = (): ToolOutcome => ok({ projects: host.listProjects() });

  const getActiveProject = (): ToolOutcome => {
    const active = host.activeProject();
    if (!active) {
      return ok({ project: null });
    }
    const { canvasWidth, canvasHeight } = editor();
    return ok({ project: { ...active, canvasWidth, canvasHeight } });
  };

  const getEditorState = (): ToolOutcome => {
    const state = editor();
    return ok({
      projectId: host.activeProject()?.id ?? null,
      canvasWidth: state.canvasWidth,
      canvasHeight: state.canvasHeight,
      pageCount: state.pages.length,
      activePage: state.activePageIndex,
      activeLayerIds: state.activeLayerIds,
      canUndo: state.canUndo(),
      canRedo: state.canRedo(),
      layers: state.layers.map((layer) => describeLayer(layer, state.layers)),
    });
  };

  const openProject = (args: ToolArgs): ToolOutcome => {
    const projectId = str(args, "projectId") ?? "";
    return host.openProject(projectId)
      ? ok({ projectId })
      : fail(`Project not found: ${projectId}`);
  };

  const createProject = async (args: ToolArgs): Promise<ToolOutcome> => {
    const name = str(args, "name") ?? "New Project";
    const width = num(args, "width") ?? DEFAULT_CANVAS_WIDTH;
    const height = num(args, "height") ?? DEFAULT_CANVAS_HEIGHT;
    const projectId = await host.createProject(name, width, height);
    return ok({ projectId, canvasWidth: width, canvasHeight: height });
  };

  const saveProject = async (args: ToolArgs): Promise<ToolOutcome> => {
    const refused = wrongProject(args);
    if (refused) {
      return refused;
    }
    if (!host.activeProject()) {
      return fail("No project is open");
    }
    return ok({ projectId: await host.saveActiveProject() });
  };

  const navigate = (args: ToolArgs): ToolOutcome => {
    const page = str(args, "page") ?? "";
    host.navigate(page);
    return ok({ page });
  };

  const setCanvasSize = (args: ToolArgs): ToolOutcome => {
    const refused = wrongProject(args);
    if (refused) {
      return refused;
    }
    const width = num(args, "width");
    const height = num(args, "height");
    if (!(width && height)) {
      return fail("width and height are required");
    }
    editor().setCanvasSize(width, height);
    return ok({ canvasWidth: width, canvasHeight: height });
  };

  const setBackgroundColor = (args: ToolArgs): ToolOutcome => {
    const refused = wrongProject(args);
    if (refused) {
      return refused;
    }
    const color = str(args, "color") ?? "#000000";
    const state = editor();
    const bottom = state.layers[0];
    if (
      bottom &&
      isFullCanvasRect(bottom, state.canvasWidth, state.canvasHeight)
    ) {
      state.pushHistory("Set Background Color");
      applyUpdates(bottom.id, { fill: color });
      return ok({ layerId: bottom.id, created: false });
    }
    const [created] = addedBy(() =>
      editor().addShapeLayer("rect", { name: "Background" })
    );
    if (!created) {
      return fail("Could not create the background layer");
    }
    applyUpdates(created.id, {
      fill: color,
      stroke: "transparent",
      strokeWidth: 0,
      cornerRadius: 0,
    });
    // Moves it to the bottom and stretches it over the canvas.
    editor().setLayerAsBackground(created.id);
    return ok({ layerId: created.id, created: true });
  };

  const addTextLayer = (args: ToolArgs): ToolOutcome => {
    const refused = wrongProject(args);
    if (refused) {
      return refused;
    }
    const [created] = addedBy(() =>
      editor().addTextLayer(str(args, "text") ?? "")
    );
    if (!created) {
      return fail("Could not create the text layer");
    }
    applyUpdates(created.id, pick(args, TEXT_CREATE_KEYS));
    return ok({ layerId: created.id, layer: describeById(created.id) });
  };

  const addShapeLayer = (args: ToolArgs): ToolOutcome => {
    const refused = wrongProject(args);
    if (refused) {
      return refused;
    }
    const shapeType = str(args, "shapeType") as
      | "rect"
      | "ellipse"
      | "polygon"
      | "star";
    const [created] = addedBy(() =>
      editor().addShapeLayer(shapeType, {
        sides: num(args, "sides"),
        starPoints: num(args, "starPoints"),
        innerRadiusRatio: num(args, "innerRadiusRatio"),
        name: str(args, "name"),
      })
    );
    if (!created) {
      return fail("Could not create the shape layer");
    }
    applyUpdates(created.id, pick(args, SHAPE_CREATE_KEYS));
    return ok({ layerId: created.id, layer: describeById(created.id) });
  };

  const readImageSource = (args: ToolArgs): ImageSource | string => {
    const source = obj(args, "source") ?? {};
    const path = str(source, "path");
    const url = str(source, "url");
    const base64 = str(source, "base64");
    const given = [path, url, base64].filter(
      (value) => value !== undefined
    ).length;
    if (given !== 1) {
      return "source needs exactly one of path, url or base64";
    }
    if (path !== undefined) {
      return { kind: "path", path };
    }
    if (url !== undefined) {
      if (!HTTP_URL.test(url)) {
        return "source.url must start with http:// or https://";
      }
      return { kind: "url", url };
    }
    const mimeType = str(source, "mimeType");
    if (!mimeType) {
      return "source.mimeType is required with source.base64";
    }
    return { kind: "base64", base64: base64 ?? "", mimeType };
  };

  const addImageLayer = async (args: ToolArgs): Promise<ToolOutcome> => {
    const refused = wrongProject(args);
    if (refused) {
      return refused;
    }
    const source = readImageSource(args);
    if (typeof source === "string") {
      return fail(source);
    }
    const image = await host.loadImage(source);
    if (!(image.width > 0 && image.height > 0)) {
      return fail("The image has no size");
    }
    // One of width or height keeps the aspect ratio; both stretch.
    const wantedWidth = num(args, "width");
    const wantedHeight = num(args, "height");
    let width = image.width;
    let height = image.height;
    if (wantedWidth !== undefined && wantedHeight !== undefined) {
      width = wantedWidth;
      height = wantedHeight;
    } else if (wantedWidth !== undefined) {
      width = wantedWidth;
      height = (image.height * wantedWidth) / image.width;
    } else if (wantedHeight !== undefined) {
      height = wantedHeight;
      width = (image.width * wantedHeight) / image.height;
    }
    const [created] = addedBy(() =>
      editor().addImageLayer(
        image.dataUrl,
        Math.round(width),
        Math.round(height)
      )
    );
    if (!created) {
      return fail("Could not create the image layer");
    }
    applyUpdates(created.id, pick(args, IMAGE_CREATE_KEYS));
    return ok({
      layerId: created.id,
      width: Math.round(width),
      height: Math.round(height),
      naturalWidth: image.width,
      naturalHeight: image.height,
    });
  };

  const updateLayer = (args: ToolArgs): ToolOutcome => {
    const refused = wrongProject(args);
    if (refused) {
      return refused;
    }
    const layerId = str(args, "layerId") ?? "";
    const updates = obj(args, "updates");
    if (!updates) {
      return fail("updates must be an object");
    }
    const layer = findLayer(layerId);
    if (!layer) {
      return fail(`Layer not found: ${layerId}`);
    }
    const problem = checkLayerUpdates(layer, updates);
    if (problem) {
      return fail(problem);
    }
    // One undo step per call, so the user can take an agent's edit back.
    editor().pushHistory("Update Layer");
    applyUpdates(layerId, updates);
    return ok({ layerId, layer: describeById(layerId) });
  };

  const removeLayer = (args: ToolArgs): ToolOutcome => {
    const refused = wrongProject(args);
    if (refused) {
      return refused;
    }
    const layerId = str(args, "layerId") ?? "";
    if (!findLayer(layerId)) {
      return fail(`Layer not found: ${layerId}`);
    }
    editor().removeLayer(layerId);
    return ok({ layerId });
  };

  const duplicateLayer = (args: ToolArgs): ToolOutcome => {
    const refused = wrongProject(args);
    if (refused) {
      return refused;
    }
    const layerId = str(args, "layerId") ?? "";
    const source = findLayer(layerId);
    if (!source) {
      return fail(`Layer not found: ${layerId}`);
    }
    const added = addedBy(() => editor().duplicateLayer(layerId));
    // A group copy adds the group header and its children: the header has
    // the source's type and no parent among the added layers.
    const addedIds = new Set(added.map((layer) => layer.id));
    const copy =
      added.find(
        (layer) =>
          layer.type === source.type &&
          !(layer.groupId && addedIds.has(layer.groupId))
      ) ?? added[0];
    if (!copy) {
      return fail("Could not duplicate the layer");
    }
    return ok({
      layerId: copy.id,
      ...(added.length > 1 ? { layerIds: added.map((layer) => layer.id) } : {}),
    });
  };

  const moveLayer = (args: ToolArgs): ToolOutcome => {
    const refused = wrongProject(args);
    if (refused) {
      return refused;
    }
    const layerId = str(args, "layerId") ?? "";
    const direction = str(args, "direction") === "down" ? "down" : "up";
    const before = editor().layers.findIndex((layer) => layer.id === layerId);
    if (before < 0) {
      return fail(`Layer not found: ${layerId}`);
    }
    const last = editor().layers.length - 1;
    if (
      (direction === "up" && before === last) ||
      (direction === "down" && before === 0)
    ) {
      return fail(
        `The layer is already at the ${direction === "up" ? "top" : "bottom"} of the stack`
      );
    }
    editor().moveLayer(layerId, direction);
    const index = editor().layers.findIndex((layer) => layer.id === layerId);
    return ok({ layerId, index, layerCount: last + 1 });
  };

  const selectLayers = (args: ToolArgs): ToolOutcome => {
    const layerIds = strList(args, "layerIds") ?? [];
    const known = new Set(editor().layers.map((layer) => layer.id));
    const missing = layerIds.filter((id) => !known.has(id));
    if (missing.length > 0) {
      return fail(`Layer not found: ${missing.join(", ")}`);
    }
    editor().setActiveLayers(layerIds);
    return ok({ activeLayerIds: layerIds });
  };

  const undo = (): ToolOutcome => {
    if (!editor().canUndo()) {
      return fail("Nothing to undo");
    }
    editor().undo();
    return ok({ canUndo: editor().canUndo(), canRedo: editor().canRedo() });
  };

  const redo = (): ToolOutcome => {
    if (!editor().canRedo()) {
      return fail("Nothing to redo");
    }
    editor().redo();
    return ok({ canUndo: editor().canUndo(), canRedo: editor().canRedo() });
  };

  const exportCanvas = async (args: ToolArgs): Promise<ToolOutcome> => {
    const page = pageLayers(args);
    if ("isError" in page) {
      return page;
    }
    const { canvasWidth, canvasHeight } = editor();
    const image = await host.render({
      layers: page.layers,
      canvasWidth,
      canvasHeight,
      outputWidth: canvasWidth,
      outputHeight: canvasHeight,
      format: "png",
      quality: 1,
    });
    const fileName =
      str(args, "fileName") ?? host.activeProject()?.name ?? "export";
    const written = await host.writeExport(image, fileName);
    return ok({
      path: written.path,
      bytes: written.bytes,
      width: image.width,
      height: image.height,
      mimeType: image.mimeType,
      pageIndex: page.pageIndex,
    });
  };

  const screenshotCanvas = async (args: ToolArgs): Promise<ToolOutcome> => {
    const page = pageLayers(args);
    if ("isError" in page) {
      return page;
    }
    const { canvasWidth, canvasHeight } = editor();
    const size = screenshotSize(
      canvasWidth,
      canvasHeight,
      num(args, "maxEdge") ?? SCREENSHOT_DEFAULT_EDGE
    );

    const wantedIds = strList(args, "layerIds");
    const showBounds = bool(args, "showLayerBounds") ?? false;
    const boxed = showBounds
      ? page.layers
          .filter(
            (layer) =>
              layer.visible && (!wantedIds || wantedIds.includes(layer.id))
          )
          .slice(-MAX_BOXES)
      : [];
    const labels = boxed.map((layer, index) => ({
      label: String(index + 1),
      layerId: layer.id,
      name: layer.name,
      type: layer.type,
      bounds: layerBounds(layer, page.layers),
    }));

    const image = await host.render({
      layers: page.layers,
      canvasWidth,
      canvasHeight,
      outputWidth: size.width,
      outputHeight: size.height,
      format: str(args, "format") === "png" ? "png" : "jpeg",
      quality: num(args, "quality") ?? DEFAULT_JPEG_QUALITY,
      boxes: labels.map((entry) => ({ label: entry.label, ...entry.bounds })),
    });
    return okWithImage(
      {
        canvasWidth,
        canvasHeight,
        imageWidth: image.width,
        imageHeight: image.height,
        scale: size.scale,
        pageIndex: page.pageIndex,
        ...(showBounds ? { boxes: labels } : {}),
      },
      { data: image.base64, mimeType: image.mimeType }
    );
  };

  const guarded =
    (
      handler: (args: ToolArgs) => ToolOutcome | Promise<ToolOutcome>
    ): ((args: ToolArgs) => Promise<ToolOutcome>) =>
    async (args) => {
      try {
        return await handler(args);
      } catch (error) {
        return fail(errorMessage(error));
      }
    };

  return {
    backstage_get_projects: guarded(getProjects),
    backstage_get_active_project: guarded(getActiveProject),
    backstage_get_editor_state: guarded(getEditorState),
    backstage_open_project: guarded(openProject),
    backstage_create_project: guarded(createProject),
    backstage_save_project: guarded(saveProject),
    backstage_navigate: guarded(navigate),
    backstage_set_canvas_size: guarded(setCanvasSize),
    backstage_set_background_color: guarded(setBackgroundColor),
    backstage_add_text_layer: guarded(addTextLayer),
    backstage_add_shape_layer: guarded(addShapeLayer),
    backstage_add_image_layer: guarded(addImageLayer),
    backstage_update_layer: guarded(updateLayer),
    backstage_remove_layer: guarded(removeLayer),
    backstage_duplicate_layer: guarded(duplicateLayer),
    backstage_move_layer: guarded(moveLayer),
    backstage_select_layers: guarded(selectLayers),
    backstage_undo: guarded(undo),
    backstage_redo: guarded(redo),
    backstage_export_canvas: guarded(exportCanvas),
    backstage_screenshot_canvas: guarded(screenshotCanvas),
  };
};
