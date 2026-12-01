/**
 * Layer factories and a loaded editor store for image editor tests.
 */
import {
  createEditorStore,
  type EditorStore,
  type GroupLayer,
  type ImageLayer,
  type Layer,
  type ShapeLayer,
  type TextLayer,
} from "@/stores/use-editor-store";

const base = {
  visible: true,
  locked: false,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
};

export const rectLayer = (
  id: string,
  extra: Partial<ShapeLayer> = {}
): ShapeLayer => ({
  ...base,
  id,
  name: id,
  type: "shape",
  shapeType: "rect",
  x: 10,
  y: 10,
  width: 100,
  height: 50,
  fill: "#ff0000",
  stroke: "",
  strokeWidth: 0,
  cornerRadius: 0,
  ...extra,
});

/** The page's own locked white Background rect. */
export const pageBackground = (
  width: number,
  height: number,
  id = "bg"
): ShapeLayer =>
  rectLayer(id, {
    name: "Background",
    locked: true,
    x: 0,
    y: 0,
    width,
    height,
    fill: "#ffffff",
  });

export const imageLayer = (
  id: string,
  extra: Partial<ImageLayer> = {}
): ImageLayer => ({
  ...base,
  id,
  name: id,
  type: "image",
  dataUrl: "data:image/png;base64,AAAA",
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  cornerRadius: 0,
  ...extra,
});

export const textLayer = (
  id: string,
  extra: Partial<TextLayer> = {}
): TextLayer => ({
  ...base,
  id,
  name: id,
  type: "text",
  text: "Hello",
  x: 0,
  y: 0,
  width: 300,
  fontSize: 40,
  fontFamily: "Inter",
  fontStyle: "normal",
  fill: "#000000",
  stroke: "",
  strokeWidth: 0,
  shadowColor: "",
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  ...extra,
});

export const groupLayer = (
  id: string,
  extra: Partial<GroupLayer> = {}
): GroupLayer => ({
  ...base,
  id,
  name: id,
  type: "group",
  x: 0,
  y: 0,
  collapsed: false,
  ...extra,
});

/** A fresh store (one per image tab in the app) holding one page. */
export const storeWithLayers = (
  layers: Layer[],
  canvas = { width: 1280, height: 720 }
): EditorStore => {
  const store = createEditorStore();
  store.setState({
    pages: [{ id: "page-1", layers }],
    activePageIndex: 0,
    layers,
    activeLayerIds: [],
    historyPast: [],
    historyFuture: [],
    historyIndex: -1,
    userGuides: { h: [], v: [] },
    canvasWidth: canvas.width,
    canvasHeight: canvas.height,
  });
  return store;
};
