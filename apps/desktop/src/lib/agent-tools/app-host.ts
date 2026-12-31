// The real `ImageToolHost`: the app's stores, the canvas renderer and the
// Rust commands that read and write files for agent tools
// (`src-tauri/src/tools/files.rs`).

import { invoke } from "@tauri-apps/api/core";
import { renderLayersToCanvas } from "@/lib/canvas-renderer";
import { watermarkCanvas } from "@/lib/watermark";
import { isWatermarkRequired } from "@/lib/watermark-entitlement";
import {
  editorStoreForTab,
  holdsProject,
  isEditorStoreLoaded,
} from "@/stores/editor-store-registry";
import {
  createEditorStore,
  type EditorState,
  type EditorStore,
} from "@/stores/use-editor-store";
import { useGalleryStore } from "@/stores/use-gallery-store";
import {
  type NavigablePage,
  useNavigationStore,
} from "@/stores/use-navigation-store";
import { useTabsStore } from "@/stores/use-tabs-store";
import type {
  ActiveProject,
  BoundsBox,
  ImageSource,
  ImageToolHost,
  LoadedImage,
  RenderedImage,
  RenderRequest,
  WrittenExport,
} from "./image-host";

const DEFAULT_CANVAS_WIDTH = 1280;
const DEFAULT_CANVAS_HEIGHT = 720;
const PREVIEW_JPEG_QUALITY = 0.8;
const IMAGE_DECODE_TIMEOUT_MS = 20_000;
const BOX_COLOR = "#ff2d95";
const BOX_LABEL_TEXT = "#ffffff";
const DEGREES_TO_RADIANS = Math.PI / 180;

interface ImageBytes {
  base64: string;
  mimeType: string;
}

const activeProjectTab = () => {
  const { activeTabId, tabs } = useTabsStore.getState();
  if (!activeTabId) {
    return null;
  }
  const tab = tabs.find((candidate) => candidate.id === activeTabId);
  return tab && tab.kind === "project" ? tab : null;
};

// Agent tools act on the focused image tab only. With no image in focus
// they get a detached store, so nothing they do lands in a hidden tab.
let detachedEditor: EditorStore | null = null;
const focusedEditorState = (): EditorState => {
  const tab = activeProjectTab();
  if (tab) {
    return editorStoreForTab(tab.id).getState();
  }
  detachedEditor ??= createEditorStore();
  return detachedEditor.getState();
};

const activeProject = (): ActiveProject | null => {
  const tab = activeProjectTab();
  if (!tab) {
    return null;
  }
  const thumbnail = useGalleryStore
    .getState()
    .thumbnails.find((candidate) => candidate.id === tab.thumbnailId);
  return { id: tab.thumbnailId, name: thumbnail?.name ?? tab.name };
};

const base64Of = (dataUrl: string): string =>
  dataUrl.slice(dataUrl.indexOf(",") + 1);

const decodeImage = (dataUrl: string): Promise<LoadedImage> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => {
      reject(new Error("The image took too long to decode"));
    }, IMAGE_DECODE_TIMEOUT_MS);
    image.onload = () => {
      clearTimeout(timer);
      resolve({
        dataUrl,
        width: image.naturalWidth,
        height: image.naturalHeight,
      });
    };
    image.onerror = () => {
      clearTimeout(timer);
      reject(new Error("The data is not an image this app can decode"));
    };
    image.src = dataUrl;
  });

const loadImage = async (source: ImageSource): Promise<LoadedImage> => {
  if (source.kind === "base64") {
    return await decodeImage(`data:${source.mimeType};base64,${source.base64}`);
  }
  // Rust checks the path or URL, the size and the first bytes of the file.
  const bytes =
    source.kind === "path"
      ? await invoke<ImageBytes>("agent_read_image_file", { path: source.path })
      : await invoke<ImageBytes>("agent_fetch_image", { url: source.url });
  return await decodeImage(`data:${bytes.mimeType};base64,${bytes.base64}`);
};

const drawBoxes = (
  ctx: CanvasRenderingContext2D,
  boxes: readonly BoundsBox[],
  scale: number
): void => {
  const lineWidth = Math.max(1, Math.round(ctx.canvas.width / 500));
  const fontSize = Math.max(10, Math.round(ctx.canvas.width / 70));
  ctx.lineWidth = lineWidth;
  ctx.font = `bold ${fontSize}px sans-serif`;
  ctx.textBaseline = "top";
  for (const box of boxes) {
    ctx.save();
    ctx.translate(box.x * scale, box.y * scale);
    ctx.rotate(box.rotation * DEGREES_TO_RADIANS);
    ctx.strokeStyle = BOX_COLOR;
    ctx.strokeRect(0, 0, box.width * scale, box.height * scale);
    const padding = Math.round(fontSize / 4);
    const labelWidth = ctx.measureText(box.label).width + padding * 2;
    ctx.fillStyle = BOX_COLOR;
    ctx.fillRect(0, 0, labelWidth, fontSize + padding * 2);
    ctx.fillStyle = BOX_LABEL_TEXT;
    ctx.fillText(box.label, padding, padding);
    ctx.restore();
  }
};

const render = async (request: RenderRequest): Promise<RenderedImage> => {
  const full = document.createElement("canvas");
  full.width = request.canvasWidth;
  full.height = request.canvasHeight;
  await renderLayersToCanvas(
    [...request.layers],
    request.canvasWidth,
    request.canvasHeight,
    full
  );

  const boxes = request.boxes ?? [];
  const sameSize =
    request.outputWidth === request.canvasWidth &&
    request.outputHeight === request.canvasHeight;
  let output = full;
  if (!sameSize || boxes.length > 0 || request.format === "jpeg") {
    output = document.createElement("canvas");
    output.width = request.outputWidth;
    output.height = request.outputHeight;
    const ctx = output.getContext("2d");
    if (!ctx) {
      throw new Error("Could not create a canvas to render into");
    }
    if (request.format === "jpeg") {
      // JPEG has no transparency; empty canvas areas would turn black.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, output.width, output.height);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(full, 0, 0, output.width, output.height);
    if (boxes.length > 0) {
      drawBoxes(ctx, boxes, request.outputWidth / request.canvasWidth);
    }
  }

  // Exported files of a free user carry the badge, like the Export dialog's
  if (request.forExport && isWatermarkRequired()) {
    watermarkCanvas(output);
  }

  const mimeType = request.format === "png" ? "image/png" : "image/jpeg";
  const dataUrl = output.toDataURL(mimeType, request.quality);
  return {
    base64: base64Of(dataUrl),
    mimeType,
    width: output.width,
    height: output.height,
  };
};

const writeExport = (
  image: RenderedImage,
  fileName: string
): Promise<WrittenExport> =>
  invoke<WrittenExport>("agent_write_export", {
    fileName,
    extension: image.mimeType === "image/png" ? "png" : "jpg",
    dataBase64: image.base64,
  });

const createProject = async (
  name: string,
  width: number,
  height: number
): Promise<string> => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, width, height);
  }
  const previewDataUrl = canvas.toDataURL("image/jpeg", PREVIEW_JPEG_QUALITY);
  const projectId = await useGalleryStore
    .getState()
    .saveProject(null, name, previewDataUrl, [], width, height, { pages: [] });
  const thumbnail = useGalleryStore
    .getState()
    .thumbnails.find((candidate) => candidate.id === projectId);
  if (thumbnail) {
    useTabsStore.getState().openTab(thumbnail);
  }
  return projectId;
};

const saveActiveProject = async (): Promise<string> => {
  const tab = activeProjectTab();
  if (!tab) {
    throw new Error("No project is open");
  }
  const thumbnail = useGalleryStore
    .getState()
    .thumbnails.find((candidate) => candidate.id === tab.thumbnailId);
  const editor = editorStoreForTab(tab.id);
  // The canvas is still empty: saving it would replace the project
  if (!(isEditorStoreLoaded(tab.id) && holdsProject(editor))) {
    throw new Error(
      "The project is still loading or could not be opened, so it was not saved"
    );
  }
  // An edit made while the file is written is not in the file
  const { layers, canvasWidth, canvasHeight, historyIndex, pages, userGuides } =
    editor.getState();
  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  await renderLayersToCanvas(layers, canvasWidth, canvasHeight, canvas);
  const previewDataUrl = canvas.toDataURL("image/jpeg", PREVIEW_JPEG_QUALITY);
  const savedId = await useGalleryStore
    .getState()
    .saveProject(
      tab.thumbnailId,
      thumbnail?.name ?? tab.name,
      previewDataUrl,
      [],
      canvasWidth,
      canvasHeight,
      { pages, userGuides }
    );
  useTabsStore.getState().markTabSaved(tab.id, historyIndex);
  return savedId;
};

export const appImageHost: ImageToolHost = {
  editor: focusedEditorState,
  listProjects: () =>
    useGalleryStore.getState().thumbnails.map((thumbnail) => ({
      id: thumbnail.id,
      name: thumbnail.name,
      createdAt: thumbnail.createdAt,
      updatedAt: thumbnail.updatedAt,
      canvasWidth: thumbnail.canvasWidth ?? DEFAULT_CANVAS_WIDTH,
      canvasHeight: thumbnail.canvasHeight ?? DEFAULT_CANVAS_HEIGHT,
    })),
  activeProject,
  openProject: (projectId) => {
    const thumbnail = useGalleryStore
      .getState()
      .thumbnails.find((candidate) => candidate.id === projectId);
    if (!thumbnail) {
      return false;
    }
    useTabsStore.getState().openTab(thumbnail);
    return true;
  },
  createProject,
  saveActiveProject,
  navigate: (page) => {
    useNavigationStore.getState().navigateTo(page as NavigablePage);
  },
  loadImage,
  render,
  writeExport,
};
