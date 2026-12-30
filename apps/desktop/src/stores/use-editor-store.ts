import { createStore } from "zustand";
import { createAddActions } from "@/stores/editor-store/add-actions";
import { createArrangeActions } from "@/stores/editor-store/arrange-actions";
import { createGroupActions } from "@/stores/editor-store/group-actions";
import { createHistoryActions } from "@/stores/editor-store/history-actions";
import { createLayerActions } from "@/stores/editor-store/layer-actions";
import { createPageActions } from "@/stores/editor-store/page-actions";
import type {
  EditorState,
  EditorStore,
  LayerAdjustments,
} from "@/stores/editor-store/types";
import { createViewActions } from "@/stores/editor-store/view-actions";
import { currentClipboard } from "@/stores/layer-clipboard";

// The store's public types; most callers import them from here.
export type {
  AnimatedImageLayer,
  DrawLayer,
  EditorSnapshot,
  EditorState,
  EditorStore,
  GroupLayer,
  ImageLayer,
  Layer,
  LayerAdjustments,
  Page,
  ShapeLayer,
  SvgLayer,
  TextLayer,
} from "@/stores/editor-store/types";

export const DEFAULT_ADJUSTMENTS: LayerAdjustments = {
  brightness: 0,
  contrast: 0,
  hue: 0,
  saturation: 0,
  blur: 0,
  sharpen: 0,
  invert: false,
  sepia: false,
  grayscale: false,
};

/**
 * State of ONE open image. Each image tab gets its own store (see
 * `editorStoreForTab`), so two images in a split never share layers, undo,
 * selection or tool settings.
 */
export const createEditorStore = (): EditorStore =>
  createStore<EditorState>()((set, get) => ({
    pages: [{ id: crypto.randomUUID(), layers: [] }],
    activePageIndex: 0,
    layers: [],
    activeLayerIds: [],
    activeTool: "select",
    canvasWidth: 1280,
    canvasHeight: 720,
    brushSize: 20,
    brushColor: "#000000",
    brushOpacity: 1,
    magicSelectTolerance: 32,
    selectActiveLayerOnly: false,
    historyPast: [],
    historyFuture: [],
    historyIndex: -1,
    clipboard: currentClipboard(),
    showRulers: true,
    showGrid: true,
    userGuides: { h: [], v: [] },

    ...createAddActions(set, get),
    ...createLayerActions(set, get),
    ...createArrangeActions(set, get),
    ...createGroupActions(set, get),
    ...createPageActions(set, get),
    ...createHistoryActions(set, get),
    ...createViewActions(set, get),
  }));
