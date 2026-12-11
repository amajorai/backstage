import { createStore, type StoreApi } from "zustand";
import { planSetAsBackground } from "@/lib/layer-background";
import {
  type AlignEdge,
  type DistributeAxis,
  type DistributeMode,
  planAlign,
  planDistribute,
  planTranslate,
} from "@/lib/layer-geometry";
import { planRemoveFromGroup } from "@/lib/layer-group-move";
import {
  buildParentMap,
  cloneLayersWithNewIds,
  collectCopyLayers,
  duplicateUnits,
  isDescendantOf,
  moveUnitStep,
  moveUnitToEdge,
  reorderStack,
} from "@/lib/layer-stack";
import { measureTextLayer } from "@/lib/text-measure";
import {
  alignLabel,
  keepExistingLayerIds,
  pagesWithMoves,
} from "@/stores/editor-store-helpers";
import { currentClipboard, setLayerClipboard } from "@/stores/layer-clipboard";

// Base layer properties
interface BaseLayer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
  groupId?: string;
}
export interface LayerAdjustments {
  brightness: number; // -100 to 100, default 0
  contrast: number; // -100 to 100, default 0
  hue: number; // -180 to 180, default 0
  saturation: number; // -100 to 100, default 0
  blur: number; // 0 to 20, default 0
  sharpen: number;
  invert: boolean;
  sepia: boolean;
  grayscale: boolean;
}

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

// Image layer
export interface ImageLayer extends BaseLayer {
  type: "image";
  dataUrl: string;
  baseDataUrl?: string;
  imageColorMap?: Record<string, string>;
  width: number;
  height: number;
  cornerRadius: number | [number, number, number, number];
  adjustments?: LayerAdjustments;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  glowColor?: string;
  glowSize?: number;
  flipHorizontal?: boolean;
  flipVertical?: boolean;
  lockAspectRatio?: boolean;
  fillMode?: "fit" | "fill" | "stretch";
}
// Text layer with rich styling
export interface TextLayer extends BaseLayer {
  type: "text";
  text: string;
  width: number;
  fontSize: number;
  fontFamily: string;
  fontStyle: "normal" | "bold" | "italic" | "bold italic";
  fill: string;
  stroke: string;
  strokeWidth: number;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  textDecoration?: "" | "underline" | "line-through" | "underline line-through";
  align?: "left" | "center" | "right";
  lineHeight?: number;
  letterSpacing?: number;
  textTransform?: "none" | "uppercase" | "lowercase" | "capitalize";
  glowColor?: string;
  glowSize?: number;
  backgroundColor?: string;
  backgroundPadding?: number;
  backgroundCornerRadius?: number;
}
// Shape layer
export interface ShapeLayer extends BaseLayer {
  type: "shape";
  shapeType: "rect" | "ellipse" | "polygon" | "star";
  width: number;
  height: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  cornerRadius: number | [number, number, number, number];
  sides?: number;
  starPoints?: number;
  innerRadiusRatio?: number;
}
// Animated Image layer (for APNGs like Fluent Emojis)
export interface AnimatedImageLayer extends BaseLayer {
  type: "animated-image";
  frames: string[]; // Array of data URLs for each frame
  delays: number[]; // Delay for each frame in ms
  currentFrame: number;
  width: number;
  height: number;
  cornerRadius: number | [number, number, number, number];
  adjustments?: LayerAdjustments;
}
// Draw layer: raster paint/draw strokes, always full-canvas or per-layer
export interface DrawLayer extends BaseLayer {
  type: "draw";
  dataUrl: string;
  width: number;
  height: number;
  adjustments?: LayerAdjustments;
}
// SVG layer: stores raw SVG string with editable color map
export interface SvgLayer extends BaseLayer {
  type: "svg";
  svgString: string;
  colorMap: Record<string, string>;
  width: number;
  height: number;
}
// Group layer: a folder that contains other layers (children have groupId === group.id)
// Children are stored contiguously in the flat layers array immediately after this header.
export interface GroupLayer extends BaseLayer {
  type: "group";
  collapsed: boolean;
}
export type Layer =
  | ImageLayer
  | TextLayer
  | ShapeLayer
  | AnimatedImageLayer
  | DrawLayer
  | SvgLayer
  | GroupLayer;

export interface EditorSnapshot {
  pages: Page[];
  activePageIndex: number;
  layers: Layer[];
  activeLayerIds: string[];
  activeTool:
    | "select"
    | "text"
    | "rect"
    | "ellipse"
    | "brush"
    | "eraser"
    | "crop"
    | "eyedropper"
    | "magic-select";
  canvasWidth: number;
  canvasHeight: number;
  brushSize: number;
  brushColor: string;
  brushOpacity: number;
  magicSelectTolerance: number;
  historyPast: Array<{
    pages: Page[];
    label: string;
    userGuides: { h: number[]; v: number[] };
    canvasWidth: number;
    canvasHeight: number;
  }>;
  historyFuture: Array<{
    pages: Page[];
    label: string;
    userGuides: { h: number[]; v: number[] };
    canvasWidth: number;
    canvasHeight: number;
  }>;
  historyIndex: number;
  showRulers: boolean;
  showGrid: boolean;
  userGuides: { h: number[]; v: number[] };
  savedHistoryIndex: number;
}

export interface Page {
  id: string;
  layers: Layer[];
}

export interface EditorState {
  // Multi-page support
  pages: Page[];
  activePageIndex: number;
  // Legacy support & convenience (always reflects active page layers)
  layers: Layer[];

  activeLayerIds: string[];
  activeTool:
    | "select"
    | "text"
    | "rect"
    | "ellipse"
    | "brush"
    | "eraser"
    | "crop"
    | "eyedropper"
    | "magic-select";
  canvasWidth: number;
  canvasHeight: number;
  // Brush settings
  brushSize: number;
  brushColor: string;
  brushOpacity: number;
  magicSelectTolerance: number;
  // Select tool options
  selectActiveLayerOnly: boolean;
  // past[i].label = action that will move FROM past[i].pages TO next state
  historyPast: Array<{
    pages: Page[];
    label: string;
    userGuides: { h: number[]; v: number[] };
    canvasWidth: number;
    canvasHeight: number;
  }>;
  historyFuture: Array<{
    pages: Page[];
    label: string;
    userGuides: { h: number[]; v: number[] };
    canvasWidth: number;
    canvasHeight: number;
  }>;
  historyIndex: number; // absolute counter for unsaved-changes tracking
  clipboard: Layer[];
  // View toggles
  showRulers: boolean;
  showGrid: boolean;
  userGuides: { h: number[]; v: number[] };
  toggleRulers: () => void;
  toggleGrid: () => void;
  addGuide: (type: "h" | "v", position: number) => void;
  moveGuide: (type: "h" | "v", index: number, position: number) => void;
  removeGuide: (type: "h" | "v", index: number) => void;
  // Layer CRUD
  addImageLayer: (dataUrl: string, width: number, height: number) => void;
  addAnimatedImageLayer: (
    frames: string[],
    delays: number[],
    width: number,
    height: number
  ) => void;
  addTextLayer: (text: string) => void;
  addShapeLayer: (
    shapeType: "rect" | "ellipse" | "polygon" | "star",
    options?: {
      sides?: number;
      starPoints?: number;
      innerRadiusRatio?: number;
      name?: string;
    }
  ) => void;
  addEmptyLayer: () => void;
  addDrawLayer: (dataUrl: string, width: number, height: number) => void;
  addSvgLayer: (svgString: string, width: number, height: number) => void;
  removeLayer: (id: string) => void;
  removeLayers: (ids: string[]) => void;
  createGroup: (layerIds: string[], name?: string) => void;
  ungroup: (groupId: string) => void;
  toggleGroupCollapse: (groupId: string) => void;
  moveLayerToGroup: (layerId: string, targetGroupId: string | null) => void;
  copyLayers: () => void;
  pasteLayers: () => void;
  duplicateLayer: (id: string) => void;
  /** Duplicate the selection (groups whole) in one undo step; selects the copies. */
  duplicateLayers: (ids: string[]) => void;
  setLayerAsBackground: (id: string) => void;
  updateLayer: (id: string, updates: Partial<Layer>) => void;
  /** Several layers, each with its own changes, in one store update (no history). */
  updateLayersMap: (updates: Record<string, Partial<Layer>>) => void;
  // Arrange (P1): each call is one undo step; locked layers never move
  /** Align the selection (one unit: to the canvas). Several edges = one step. */
  alignLayers: (ids: string[], edges: AlignEdge[]) => void;
  distributeLayers: (
    ids: string[],
    axis: DistributeAxis,
    mode: DistributeMode
  ) => void;
  /** Move by (dx, dy); a burst of nudges is one undo step. */
  nudgeLayers: (ids: string[], dx: number, dy: number) => void;
  // Page CRUD
  addPage: () => void;
  removePage: (index: number) => void;
  setActivePage: (index: number) => void;
  duplicatePage: (index: number) => void;
  reorderPages: (fromIndex: number, toIndex: number) => void;

  // Selection
  setActiveLayers: (ids: string[]) => void;
  toggleLayerSelection: (id: string) => void;
  setActiveTool: (
    tool:
      | "select"
      | "text"
      | "rect"
      | "ellipse"
      | "brush"
      | "eraser"
      | "crop"
      | "eyedropper"
      | "magic-select"
  ) => void;
  // Brush settings
  setBrushSize: (size: number) => void;
  setBrushColor: (color: string) => void;
  setBrushOpacity: (opacity: number) => void;
  setMagicSelectTolerance: (tolerance: number) => void;
  setSelectActiveLayerOnly: (value: boolean) => void;
  // Ordering
  moveLayer: (id: string, direction: "up" | "down") => void;
  /**
   * Splice-style move; a group moves whole. The moved unit's group follows
   * the drop slot, or `parentId` when given (null: page level).
   */
  reorderLayers: (
    fromIndex: number,
    toIndex: number,
    parentId?: string | null
  ) => void;
  /** Bring to front / send to back among the layer's siblings (groups whole). */
  arrangeLayer: (id: string, edge: "front" | "back") => void;
  // Canvas
  setCanvasSize: (width: number, height: number) => void;
  reset: () => void;
  // History
  pushHistory: (label?: string) => void;
  /**
   * Like `pushHistory`, but the step goes back to `pages` instead of the
   * current pages: for an edit whose "before" was taken earlier, such as a
   * canvas transform that is only known to be a change when it ends.
   */
  pushHistoryFrom: (pages: Page[], label?: string) => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  jumpToHistory: (panelIndex: number) => void;
  // Internal helper to sync state
  _syncLayers: (pages: Page[], activeIndex: number) => void;
  resetHistoryIndex: (index: number) => void;
}

/** Offset of pasted and duplicated copies, so they are visible at once. */
const PASTE_OFFSET = 20;

/** Arrow keys pressed within this pause belong to one nudge undo step. */
const NUDGE_BURST_MS = 1000;

export type EditorStore = StoreApi<EditorState>;

/**
 * State of ONE open image. Each image tab gets its own store (see
 * `editorStoreForTab`), so two images in a split never share layers, undo,
 * selection or tool settings.
 */
export const createEditorStore = (): EditorStore =>
  createStore<EditorState>()((set, get) => {
    // Last nudge: which layers, when, and the history index right after it. Any
    // other history change in between (an edit, undo) starts a new step.
    let lastNudge = { key: "", at: 0, historyIndex: Number.NaN };
    return {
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

      toggleRulers: () => set((s) => ({ showRulers: !s.showRulers })),
      toggleGrid: () => set((s) => ({ showGrid: !s.showGrid })),

      addGuide: (type, position) => {
        get().pushHistory(type === "h" ? "Add H Guide" : "Add V Guide");
        set((s) => ({
          userGuides: {
            ...s.userGuides,
            [type]: [...s.userGuides[type], position],
          },
        }));
      },

      moveGuide: (type, index, position) => {
        get().pushHistory(type === "h" ? "Move H Guide" : "Move V Guide");
        set((s) => ({
          userGuides: {
            ...s.userGuides,
            [type]: s.userGuides[type].map((v, i) =>
              i === index ? position : v
            ),
          },
        }));
      },

      removeGuide: (type, index) => {
        get().pushHistory(type === "h" ? "Remove H Guide" : "Remove V Guide");
        set((s) => ({
          userGuides: {
            ...s.userGuides,
            [type]: s.userGuides[type].filter((_, i) => i !== index),
          },
        }));
      },

      _syncLayers: (pages, activeIndex) => {
        set({
          pages,
          activePageIndex: activeIndex,
          layers: pages[activeIndex]?.layers || [],
        });
      },

      resetHistoryIndex: (index) => {
        set({ historyIndex: index });
      },

      addImageLayer: (dataUrl, width, height) => {
        get().pushHistory("Add Image");
        const newLayer: ImageLayer = {
          id: crypto.randomUUID(),
          type: "image",
          name: "Image",
          visible: true,
          locked: false,
          x: 0,
          y: 0,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          dataUrl,
          width,
          height,
          cornerRadius: 0,
        };

        const { pages, activePageIndex } = get();
        const newPages = [...pages];
        newPages[activePageIndex] = {
          ...newPages[activePageIndex],
          layers: [...newPages[activePageIndex].layers, newLayer],
        };

        set(() => ({
          pages: newPages,
          layers: newPages[activePageIndex].layers,
          activeLayerIds: [newLayer.id],
        }));
      },

      addAnimatedImageLayer: (frames, delays, width, height) => {
        get().pushHistory("Add Animation");
        const newLayer: AnimatedImageLayer = {
          id: crypto.randomUUID(),
          type: "animated-image",
          name: "Animated Image",
          visible: true,
          locked: false,
          x: 0,
          y: 0,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          frames,
          delays,
          currentFrame: 0,
          width,
          height,
          cornerRadius: 0,
        };

        const { pages, activePageIndex } = get();
        const newPages = [...pages];
        newPages[activePageIndex] = {
          ...newPages[activePageIndex],
          layers: [...newPages[activePageIndex].layers, newLayer],
        };

        set(() => ({
          pages: newPages,
          layers: newPages[activePageIndex].layers,
          activeLayerIds: [newLayer.id],
        }));
      },

      addTextLayer: (text) => {
        get().pushHistory("Add Text");
        const newLayer: TextLayer = {
          id: crypto.randomUUID(),
          type: "text",
          name: text.slice(0, 20) || "Text",
          visible: true,
          locked: false,
          x: 100,
          y: 100,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          text,
          width: 300,
          fontSize: 48,
          fontFamily: "Inter",
          fontStyle: "normal",
          fill: "#ffffff",
          stroke: "",
          strokeWidth: 0,
          shadowColor: "rgba(0,0,0,0.5)",
          shadowBlur: 0,
          shadowOffsetX: 0,
          shadowOffsetY: 0,
        };

        const { pages, activePageIndex } = get();
        const newPages = [...pages];
        newPages[activePageIndex] = {
          ...newPages[activePageIndex],
          layers: [...newPages[activePageIndex].layers, newLayer],
        };

        set(() => ({
          pages: newPages,
          layers: newPages[activePageIndex].layers,
          activeLayerIds: [newLayer.id],
        }));
      },

      addDrawLayer: (dataUrl, width, height) => {
        get().pushHistory("Draw");
        const newLayer: DrawLayer = {
          id: crypto.randomUUID(),
          type: "draw",
          name: "Paint",
          visible: true,
          locked: false,
          x: 0,
          y: 0,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          dataUrl,
          width,
          height,
        };

        const { pages, activePageIndex } = get();
        const newPages = [...pages];
        newPages[activePageIndex] = {
          ...newPages[activePageIndex],
          layers: [...newPages[activePageIndex].layers, newLayer],
        };

        set(() => ({
          pages: newPages,
          layers: newPages[activePageIndex].layers,
          activeLayerIds: [newLayer.id],
        }));
      },

      addSvgLayer: (svgString, width, height) => {
        get().pushHistory("Add SVG");
        const newLayer: SvgLayer = {
          id: crypto.randomUUID(),
          type: "svg",
          name: "SVG",
          visible: true,
          locked: false,
          x: 0,
          y: 0,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          svgString,
          colorMap: {},
          width,
          height,
        };

        const { pages, activePageIndex } = get();
        const newPages = [...pages];
        newPages[activePageIndex] = {
          ...newPages[activePageIndex],
          layers: [...newPages[activePageIndex].layers, newLayer],
        };

        set(() => ({
          pages: newPages,
          layers: newPages[activePageIndex].layers,
          activeLayerIds: [newLayer.id],
        }));
      },

      addShapeLayer: (shapeType, options) => {
        get().pushHistory("Add Shape");
        const getDefaultName = () => {
          if (options?.name) return options.name;
          if (shapeType === "rect") return "Rectangle";
          if (shapeType === "ellipse") return "Ellipse";
          if (shapeType === "star") return "Star";
          const s = options?.sides ?? 6;
          if (s === 3) return "Triangle";
          if (s === 4) return "Diamond";
          if (s === 5) return "Pentagon";
          if (s === 6) return "Hexagon";
          if (s === 8) return "Octagon";
          return `Polygon ${s}`;
        };
        const newLayer: ShapeLayer = {
          id: crypto.randomUUID(),
          type: "shape",
          name: getDefaultName(),
          visible: true,
          locked: false,
          x: 100,
          y: 100,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          shapeType,
          width: 200,
          height: 150,
          fill: "#3b82f6",
          stroke: "#1d4ed8",
          strokeWidth: 2,
          cornerRadius: shapeType === "rect" ? 8 : 0,
          ...(shapeType === "polygon" ? { sides: options?.sides ?? 6 } : {}),
          ...(shapeType === "star"
            ? {
                starPoints: options?.starPoints ?? 5,
                innerRadiusRatio: options?.innerRadiusRatio ?? 0.5,
              }
            : {}),
        };

        const { pages, activePageIndex } = get();
        const newPages = [...pages];
        newPages[activePageIndex] = {
          ...newPages[activePageIndex],
          layers: [...newPages[activePageIndex].layers, newLayer],
        };

        set(() => ({
          pages: newPages,
          layers: newPages[activePageIndex].layers,
          activeLayerIds: [newLayer.id],
        }));
      },

      addEmptyLayer: () => {
        get().pushHistory("Add Layer");
        const { pages, activePageIndex, canvasWidth, canvasHeight } = get();
        const newLayer: ShapeLayer = {
          id: crypto.randomUUID(),
          type: "shape",
          name: "Layer",
          visible: true,
          locked: false,
          x: 0,
          y: 0,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          shapeType: "rect",
          width: canvasWidth,
          height: canvasHeight,
          fill: "rgba(0,0,0,0)",
          stroke: "rgba(0,0,0,0)",
          strokeWidth: 0,
          cornerRadius: 0,
        };

        const newPages = [...pages];
        newPages[activePageIndex] = {
          ...newPages[activePageIndex],
          layers: [...newPages[activePageIndex].layers, newLayer],
        };

        set(() => ({
          pages: newPages,
          layers: newPages[activePageIndex].layers,
          activeLayerIds: [newLayer.id],
        }));
      },

      removeLayer: (id) => {
        get().pushHistory("Delete Layer");
        const { pages, activePageIndex, activeLayerIds } = get();
        const newPages = [...pages];
        const currentCallback = newPages[activePageIndex];
        // A group goes with all its descendants (nested groups too)
        const parents = buildParentMap(currentCallback.layers);
        const newLayers = currentCallback.layers.filter(
          (l) => l.id !== id && !isDescendantOf(parents, l.id, id)
        );

        const removedIds = new Set(
          currentCallback.layers
            .filter((l) => !newLayers.find((nl) => nl.id === l.id))
            .map((l) => l.id)
        );

        newPages[activePageIndex] = { ...currentCallback, layers: newLayers };

        set(() => ({
          pages: newPages,
          layers: newLayers,
          activeLayerIds: activeLayerIds.filter((aid) => !removedIds.has(aid)),
        }));
      },

      removeLayers: (ids) => {
        const { pages, activePageIndex, activeLayerIds } = get();
        const newPages = [...pages];
        const currentCallback = newPages[activePageIndex];
        const idsToRemove = new Set(ids);

        // Don't remove locked layers
        const layersToRemove = currentCallback.layers.filter(
          (l) => idsToRemove.has(l.id) && !l.locked
        );
        const safeIdsToRemove = new Set(layersToRemove.map((l) => l.id));

        if (safeIdsToRemove.size === 0) {
          return;
        }
        // Pushed after the no-op guard so nothing-to-do adds no undo step (B2)
        get().pushHistory("Delete Layers");

        // Also remove all descendants of any groups being removed
        const groupIdsToRemove = layersToRemove
          .filter((l) => l.type === "group")
          .map((l) => l.id);
        const parents = buildParentMap(currentCallback.layers);

        newPages[activePageIndex] = {
          ...currentCallback,
          layers: currentCallback.layers.filter(
            (l) =>
              !(
                safeIdsToRemove.has(l.id) ||
                groupIdsToRemove.some((g) => isDescendantOf(parents, l.id, g))
              )
          ),
        };

        set(() => ({
          pages: newPages,
          layers: newPages[activePageIndex].layers,
          activeLayerIds: activeLayerIds.filter(
            (id) => !safeIdsToRemove.has(id)
          ),
        }));
      },

      copyLayers: () => {
        const { layers, activeLayerIds } = get();
        // A selected group is copied with its whole span (B7)
        const layersToCopy = collectCopyLayers(layers, activeLayerIds);

        if (layersToCopy.length > 0) {
          const clipped: Layer[] = JSON.parse(JSON.stringify(layersToCopy));
          setLayerClipboard(clipped);
          set({ clipboard: clipped });
        }
      },

      pasteLayers: () => {
        // The shared clipboard: a copy made in another image tab counts too
        const clipboard = currentClipboard();
        if (clipboard.length === 0) return;

        get().pushHistory("Paste");
        const { pages, activePageIndex } = get();
        const newPages = [...pages];
        const currentCallback = newPages[activePageIndex];

        // New ids; pasted children point to their pasted header, and a child
        // copied without its group does not claim the original group (B7)
        const { layers: newLayers, rootIds } = cloneLayersWithNewIds(
          clipboard,
          PASTE_OFFSET,
          () => crypto.randomUUID()
        );

        newPages[activePageIndex] = {
          ...currentCallback,
          layers: [...currentCallback.layers, ...newLayers],
        };

        set(() => ({
          pages: newPages,
          layers: newPages[activePageIndex].layers,
          activeLayerIds: rootIds,
        }));
      },

      duplicateLayer: (id) => get().duplicateLayers([id]),

      duplicateLayers: (ids) => {
        const { pages, activePageIndex } = get();
        // Canva-style: each copy sits just above its source, offset like paste;
        // a group is copied with its whole span (nested groups too) and a child
        // copy stays in its group (B5, B6)
        const result = duplicateUnits(
          pages[activePageIndex].layers,
          ids,
          PASTE_OFFSET,
          () => crypto.randomUUID()
        );
        if (!result || result.newIds.length === 0) return;
        get().pushHistory(
          result.newIds.length > 1 ? "Duplicate Layers" : "Duplicate Layer"
        );
        const newPages = [...pages];
        newPages[activePageIndex] = {
          ...newPages[activePageIndex],
          layers: result.layers,
        };
        set({
          pages: newPages,
          layers: result.layers,
          activeLayerIds: result.newIds,
        });
      },

      setLayerAsBackground: (id) => {
        const { layers, pages, activePageIndex, canvasWidth, canvasHeight } =
          get();
        // Right above the page's locked Background rect, covering the page (B1)
        const newLayers = planSetAsBackground(layers, id, {
          width: canvasWidth,
          height: canvasHeight,
        });
        if (!newLayers) return;
        get().pushHistory("Set Background");
        const newPages = [...pages];
        newPages[activePageIndex] = {
          ...newPages[activePageIndex],
          layers: newLayers,
        };
        set({ pages: newPages, layers: newLayers });
      },

      updateLayer: (id, updates) => {
        const { pages, activePageIndex } = get();
        const newPages = [...pages];
        const currentCallback = newPages[activePageIndex];

        newPages[activePageIndex] = {
          ...currentCallback,
          layers: currentCallback.layers.map((l) =>
            l.id === id ? ({ ...l, ...updates } as Layer) : l
          ),
        };

        set(() => ({
          pages: newPages,
          layers: newPages[activePageIndex].layers,
        }));
      },

      updateLayersMap: (updates) => {
        const { pages, activePageIndex } = get();
        const newPages = [...pages];
        const page = newPages[activePageIndex];
        newPages[activePageIndex] = {
          ...page,
          layers: page.layers.map((l) => {
            const changes = updates[l.id];
            return changes ? ({ ...l, ...changes } as Layer) : l;
          }),
        };
        set({ pages: newPages, layers: newPages[activePageIndex].layers });
      },

      alignLayers: (ids, edges) => {
        const { layers, canvasWidth, canvasHeight, pages, activePageIndex } =
          get();
        const moves = planAlign(
          layers,
          ids,
          edges,
          { width: canvasWidth, height: canvasHeight },
          measureTextLayer
        );
        // Already aligned: no undo step (B2 pattern)
        if (moves.size === 0) {
          return;
        }
        get().pushHistory(alignLabel(edges));
        const newPages = pagesWithMoves(pages, activePageIndex, moves);
        set({ pages: newPages, layers: newPages[activePageIndex].layers });
      },

      distributeLayers: (ids, axis, mode) => {
        const { layers, pages, activePageIndex } = get();
        const moves = planDistribute(layers, ids, axis, mode, measureTextLayer);
        if (moves.size === 0) {
          return;
        }
        get().pushHistory(
          axis === "horizontal"
            ? "Distribute Horizontally"
            : "Distribute Vertically"
        );
        const newPages = pagesWithMoves(pages, activePageIndex, moves);
        set({ pages: newPages, layers: newPages[activePageIndex].layers });
      },

      nudgeLayers: (ids, dx, dy) => {
        const { layers, pages, activePageIndex, historyIndex } = get();
        const moves = planTranslate(layers, ids, dx, dy);
        if (moves.size === 0) {
          return;
        }
        const now = Date.now();
        const key = `${activePageIndex}|${[...ids].sort((a, b) => a.localeCompare(b)).join(",")}`;
        const continuesBurst =
          key === lastNudge.key &&
          now - lastNudge.at < NUDGE_BURST_MS &&
          historyIndex === lastNudge.historyIndex;
        if (!continuesBurst) {
          get().pushHistory("Nudge");
        }
        const newPages = pagesWithMoves(pages, activePageIndex, moves);
        set({ pages: newPages, layers: newPages[activePageIndex].layers });
        lastNudge = { key, at: now, historyIndex: get().historyIndex };
      },

      setActiveLayers: (ids) => set({ activeLayerIds: ids }),
      toggleLayerSelection: (id) =>
        set((state) => {
          const currentIds = state.activeLayerIds;
          if (currentIds.includes(id)) {
            return { activeLayerIds: currentIds.filter((i) => i !== id) };
          }
          return { activeLayerIds: [...currentIds, id] };
        }),
      setActiveTool: (tool) => set({ activeTool: tool }),
      setBrushSize: (size) => set({ brushSize: size }),
      setBrushColor: (color) => set({ brushColor: color }),
      setBrushOpacity: (opacity) => set({ brushOpacity: opacity }),
      setMagicSelectTolerance: (tolerance) =>
        set({ magicSelectTolerance: tolerance }),

      setSelectActiveLayerOnly: (value) =>
        set({ selectActiveLayerOnly: value }),

      // Ordering works on units (a group header with its whole span, or one
      // layer) among siblings, so groups stay whole (B9); see lib/layer-stack.ts
      moveLayer: (id, direction) => {
        const { pages, activePageIndex } = get();
        const layers = moveUnitStep(
          pages[activePageIndex].layers,
          id,
          direction
        );
        if (!layers) {
          return;
        }
        get().pushHistory("Reorder Layer");
        const newPages = [...pages];
        newPages[activePageIndex] = { ...newPages[activePageIndex], layers };
        set({ pages: newPages, layers });
      },

      reorderLayers: (fromIndex, toIndex, parentId) => {
        const { pages, activePageIndex } = get();
        // A group moves with its span; the moved unit joins or leaves groups by
        // where it lands, or as the caller says (B9, B47)
        const layers = reorderStack(
          pages[activePageIndex].layers,
          fromIndex,
          toIndex,
          parentId
        );
        if (!layers) {
          return;
        }
        get().pushHistory("Reorder Layers");
        const newPages = [...pages];
        newPages[activePageIndex] = { ...newPages[activePageIndex], layers };
        set({ pages: newPages, layers });
      },

      arrangeLayer: (id, edge) => {
        const { pages, activePageIndex } = get();
        const layers = moveUnitToEdge(pages[activePageIndex].layers, id, edge);
        if (!layers) {
          return;
        }
        get().pushHistory(edge === "front" ? "Bring to Front" : "Send to Back");
        const newPages = [...pages];
        newPages[activePageIndex] = { ...newPages[activePageIndex], layers };
        set({ pages: newPages, layers });
      },

      createGroup: (layerIds, name = "Group") => {
        const { pages, activePageIndex } = get();
        const layers = pages[activePageIndex].layers;

        const selectedIndices = layerIds
          .map((id) => layers.findIndex((l) => l.id === id))
          .filter((idx) => idx !== -1)
          .sort((a, b) => a - b);

        if (selectedIndices.length === 0) return;
        get().pushHistory("Group Layers");

        const groupId = crypto.randomUUID();
        const groupLayer: GroupLayer = {
          id: groupId,
          type: "group",
          name,
          visible: true,
          locked: false,
          x: 0,
          y: 0,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          collapsed: false,
        };

        // Extract selected layers in ascending index order (low z → high z)
        const selectedLayers = selectedIndices.map((idx) => ({
          ...layers[idx],
          groupId,
        }));

        // Remove selected from flat array
        const toRemove = new Set(layerIds);
        const filtered = layers.filter((l) => !toRemove.has(l.id));

        // Insertion point: where the topmost (highest index) selected layer maps to after removal
        const originalMaxIdx = selectedIndices[selectedIndices.length - 1];
        const removedBeforeMax = selectedIndices.filter(
          (i) => i < originalMaxIdx
        ).length;
        const insertAt = originalMaxIdx - removedBeforeMax;

        const newLayers = [
          ...filtered.slice(0, insertAt),
          groupLayer,
          ...selectedLayers,
          ...filtered.slice(insertAt),
        ];

        const newPages = [...pages];
        newPages[activePageIndex] = {
          ...newPages[activePageIndex],
          layers: newLayers,
        };
        set({ pages: newPages, layers: newLayers, activeLayerIds: [groupId] });
      },

      ungroup: (groupId) => {
        get().pushHistory("Ungroup");
        const { pages, activePageIndex } = get();
        const layers = pages[activePageIndex].layers;
        // Children of a nested group move up to the group's own parent
        const parentGroupId = layers.find((l) => l.id === groupId)?.groupId;

        const newLayers = layers
          .filter((l) => l.id !== groupId)
          .map((l) => {
            if (l.groupId !== groupId) return l;
            if (parentGroupId) return { ...l, groupId: parentGroupId } as Layer;
            const { groupId: _g, ...rest } = l;
            return rest as Layer;
          });

        const newPages = [...pages];
        newPages[activePageIndex] = {
          ...newPages[activePageIndex],
          layers: newLayers,
        };
        set({ pages: newPages, layers: newLayers, activeLayerIds: [] });
      },

      toggleGroupCollapse: (groupId) => {
        const { pages, activePageIndex } = get();
        const newLayers = pages[activePageIndex].layers.map((l) =>
          l.id === groupId && l.type === "group"
            ? { ...l, collapsed: !l.collapsed }
            : l
        );
        const newPages = [...pages];
        newPages[activePageIndex] = {
          ...newPages[activePageIndex],
          layers: newLayers,
        };
        set({ pages: newPages, layers: newLayers });
      },

      moveLayerToGroup: (layerId, targetGroupId) => {
        const { pages, activePageIndex } = get();
        if (!targetGroupId) {
          // Right above the group it leaves, not on top of the page (B47)
          const left = planRemoveFromGroup(
            pages[activePageIndex].layers,
            layerId
          );
          if (!left) return;
          get().pushHistory("Remove from Group");
          const newPages = [...pages];
          newPages[activePageIndex] = {
            ...newPages[activePageIndex],
            layers: left,
          };
          set({ pages: newPages, layers: left });
          return;
        }
        const layers = [...pages[activePageIndex].layers];

        const layerIdx = layers.findIndex((l) => l.id === layerId);
        if (layerIdx === -1) return;
        get().pushHistory("Move to Group");

        const [movedLayer] = layers.splice(layerIdx, 1);
        const updatedLayer = { ...movedLayer, groupId: targetGroupId } as Layer;

        // Insert just after the last child of targetGroup (or after header if no children)
        let insertAt = -1;
        for (let i = 0; i < layers.length; i++) {
          if (
            layers[i].id === targetGroupId ||
            layers[i].groupId === targetGroupId
          ) {
            insertAt = i + 1;
          }
        }
        if (insertAt === -1) layers.push(updatedLayer);
        else layers.splice(insertAt, 0, updatedLayer);

        const newPages = [...pages];
        newPages[activePageIndex] = { ...newPages[activePageIndex], layers };
        set({ pages: newPages, layers });
      },

      // Page Actions
      addPage: () => {
        get().pushHistory("Add Page");
        const { pages, canvasWidth, canvasHeight } = get();

        const bgLayer: ShapeLayer = {
          id: crypto.randomUUID(),
          type: "shape",
          shapeType: "rect",
          name: "Background",
          visible: true,
          locked: true,
          x: 0,
          y: 0,
          width: canvasWidth,
          height: canvasHeight,
          fill: "#ffffff",
          stroke: "",
          strokeWidth: 0,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          cornerRadius: 0,
        };

        const newPage: Page = {
          id: crypto.randomUUID(),
          layers: [bgLayer],
        };

        // Check if previous page has a full-size rect background, duplicate it?
        // For now, clean slate.
        const newPages = [...pages, newPage];
        const newIndex = newPages.length - 1;

        set({
          pages: newPages,
          activePageIndex: newIndex,
          layers: newPage.layers,
          activeLayerIds: [],
        });
      },

      removePage: (index) => {
        const { pages, activePageIndex } = get();
        if (pages.length <= 1) {
          return; // Cannot remove last page
        }
        get().pushHistory("Remove Page");

        const newPages = pages.filter((_, i) => i !== index);
        let newActiveIndex = activePageIndex;
        if (index === activePageIndex) {
          newActiveIndex = Math.max(0, index - 1);
        } else if (activePageIndex > index) {
          newActiveIndex = activePageIndex - 1;
        }

        set({
          pages: newPages,
          activePageIndex: newActiveIndex,
          layers: newPages[newActiveIndex].layers,
          activeLayerIds: [],
        });
      },

      setActivePage: (index) => {
        const { pages } = get();
        if (pages[index]) {
          set({
            activePageIndex: index,
            layers: pages[index].layers,
            activeLayerIds: [],
          });
        }
      },

      duplicatePage: (index) => {
        const { pages } = get();
        const pageToDup = pages[index];
        if (!pageToDup) {
          return;
        }
        get().pushHistory("Duplicate Page");

        // New id per layer; children point to their group's NEW id so groups on
        // the copy keep their children (B8)
        const idMap = new Map<string, string>();
        for (const l of pageToDup.layers) {
          idMap.set(l.id, crypto.randomUUID());
        }
        // Deep clone layers
        const newLayers = (
          JSON.parse(JSON.stringify(pageToDup.layers)) as Layer[]
        ).map((l: Layer) => ({
          ...l,
          id: idMap.get(l.id) ?? crypto.randomUUID(), // Ensure new IDs for layers
          ...(l.groupId && idMap.has(l.groupId)
            ? { groupId: idMap.get(l.groupId) }
            : {}),
        })) as Layer[];

        const newPage: Page = {
          id: crypto.randomUUID(),
          layers: newLayers,
        };

        const newPages = [...pages];
        newPages.splice(index + 1, 0, newPage);

        set({
          pages: newPages,
          activePageIndex: index + 1,
          layers: newPage.layers,
          activeLayerIds: [],
        });
      },

      reorderPages: (fromIndex, toIndex) => {
        get().pushHistory("Reorder Pages");
        const { pages, activePageIndex } = get();
        const newPages = [...pages];
        const [removed] = newPages.splice(fromIndex, 1);
        newPages.splice(toIndex, 0, removed);

        // Adjust active index if needed
        // If active page moved, track it.
        // However, usually reorder happens in UI without changing selection conceptually,
        // or we can just keep the active page ID?

        // Simple for now: just update active index if we moved the active page
        let newActiveIndex = activePageIndex;
        if (activePageIndex === fromIndex) {
          newActiveIndex = toIndex;
        } else if (activePageIndex > fromIndex && activePageIndex <= toIndex) {
          newActiveIndex = activePageIndex - 1;
        } else if (activePageIndex < fromIndex && activePageIndex >= toIndex) {
          newActiveIndex = activePageIndex + 1;
        }

        set({
          pages: newPages,
          activePageIndex: newActiveIndex,
          layers: newPages[newActiveIndex].layers,
        });
      },

      setCanvasSize: (width, height) => {
        get().pushHistory("Resize Canvas");
        const { pages, activePageIndex } = get();
        const newPages = pages.map((page) => ({
          ...page,
          layers: page.layers.map((layer) =>
            layer.name === "Background" &&
            layer.type === "shape" &&
            layer.x === 0 &&
            layer.y === 0
              ? { ...layer, width, height }
              : layer
          ),
        }));
        const newLayers = newPages[activePageIndex].layers;
        set({
          canvasWidth: width,
          canvasHeight: height,
          pages: newPages,
          layers: newLayers,
        });
      },

      reset: () => {
        const { canvasWidth, canvasHeight } = get();
        const bgLayer: ShapeLayer = {
          id: crypto.randomUUID(),
          type: "shape",
          shapeType: "rect",
          name: "Background",
          visible: true,
          locked: true,
          x: 0,
          y: 0,
          width: canvasWidth,
          height: canvasHeight,
          fill: "#ffffff",
          stroke: "",
          strokeWidth: 0,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          cornerRadius: 0,
        };

        set({
          pages: [{ id: crypto.randomUUID(), layers: [bgLayer] }],
          activePageIndex: 0,
          layers: [bgLayer],
          activeLayerIds: [],
          activeTool: "select",
          brushSize: 20,
          brushColor: "#000000",
          brushOpacity: 1,
          historyPast: [],
          historyFuture: [],
          historyIndex: -1,
          userGuides: { h: [], v: [] },
        });
      },

      pushHistory: (label = "Edit") => {
        get().pushHistoryFrom(get().pages, label);
      },

      pushHistoryFrom: (pages, label = "Edit") => {
        const { historyPast, userGuides, canvasWidth, canvasHeight } = get();
        // Pages are kept by reference (B3): every store action replaces pages,
        // page and layer objects instead of mutating them, so an old entry can
        // never change. Deep-cloning here copied every base64 image on each edit.
        const newPast = [
          ...historyPast,
          {
            pages,
            label,
            userGuides: JSON.parse(JSON.stringify(userGuides)),
            canvasWidth,
            canvasHeight,
          },
        ];
        if (newPast.length > 50) {
          newPast.shift();
        }
        set({
          historyPast: newPast,
          historyFuture: [],
          historyIndex: get().historyIndex + 1,
        });
      },

      undo: () => {
        const {
          historyPast,
          historyFuture,
          pages,
          activePageIndex,
          historyIndex,
          userGuides,
          canvasWidth,
          canvasHeight,
        } = get();
        if (historyPast.length === 0) return;

        const prev = historyPast[historyPast.length - 1];
        const newPast = historyPast.slice(0, -1);
        const newFuture = [
          {
            pages,
            label: prev.label,
            userGuides: JSON.parse(JSON.stringify(userGuides)),
            canvasWidth,
            canvasHeight,
          },
          ...historyFuture,
        ];
        const validIndex = Math.min(activePageIndex, prev.pages.length - 1);

        set({
          historyPast: newPast,
          historyFuture: newFuture,
          pages: prev.pages,
          historyIndex: historyIndex - 1,
          activePageIndex: validIndex,
          layers: prev.pages[validIndex].layers,
          activeLayerIds: keepExistingLayerIds(
            get().activeLayerIds,
            prev.pages[validIndex].layers
          ),
          userGuides: JSON.parse(JSON.stringify(prev.userGuides)),
          canvasWidth: prev.canvasWidth,
          canvasHeight: prev.canvasHeight,
        });
      },

      redo: () => {
        const {
          historyPast,
          historyFuture,
          pages,
          activePageIndex,
          historyIndex,
          userGuides,
          canvasWidth,
          canvasHeight,
        } = get();
        if (historyFuture.length === 0) return;

        const [next, ...remainingFuture] = historyFuture;
        const validIndex = Math.min(activePageIndex, next.pages.length - 1);

        set({
          historyPast: [
            ...historyPast,
            {
              pages,
              label: next.label,
              userGuides: JSON.parse(JSON.stringify(userGuides)),
              canvasWidth,
              canvasHeight,
            },
          ],
          historyFuture: remainingFuture,
          pages: next.pages,
          historyIndex: historyIndex + 1,
          activePageIndex: validIndex,
          layers: next.pages[validIndex].layers,
          activeLayerIds: keepExistingLayerIds(
            get().activeLayerIds,
            next.pages[validIndex].layers
          ),
          userGuides: JSON.parse(JSON.stringify(next.userGuides)),
          canvasWidth: next.canvasWidth,
          canvasHeight: next.canvasHeight,
        });
      },

      jumpToHistory: (panelIndex: number) => {
        const {
          historyPast,
          historyFuture,
          pages,
          activePageIndex,
          historyIndex,
          userGuides,
          canvasWidth,
          canvasHeight,
        } = get();
        // Full timeline: [past[0], ..., past[N-1], current, future[0], ...]
        const allEntries = [
          ...historyPast,
          {
            pages,
            label: "_current",
            userGuides: JSON.parse(JSON.stringify(userGuides)),
            canvasWidth,
            canvasHeight,
          },
          ...historyFuture,
        ];
        const currentPos = historyPast.length;
        if (
          panelIndex === currentPos ||
          panelIndex < 0 ||
          panelIndex >= allEntries.length
        )
          return;

        const target = allEntries[panelIndex];
        // Labels follow the same rule as undo/redo: a past entry is labelled with
        // the action that FOLLOWS its state, a future entry with the action that
        // LEADS to it. Slicing the raw entries kept past labels on future entries
        // (each row showed the previous action's name) and put "_current" in the
        // History panel.
        const leadingLabel = (pos: number): string =>
          pos <= currentPos
            ? historyPast[pos - 1].label
            : historyFuture[pos - currentPos - 1].label;
        const newPast = allEntries
          .slice(0, panelIndex)
          .map((entry, pos) => ({ ...entry, label: leadingLabel(pos + 1) }));
        const newFuture = allEntries.slice(panelIndex + 1).map((entry, i) => ({
          ...entry,
          label: leadingLabel(panelIndex + 1 + i),
        }));
        const validIndex = Math.min(activePageIndex, target.pages.length - 1);

        set({
          historyPast: newPast,
          historyFuture: newFuture,
          pages: target.pages,
          historyIndex: historyIndex + (panelIndex - currentPos),
          activePageIndex: validIndex,
          layers: target.pages[validIndex].layers,
          activeLayerIds: keepExistingLayerIds(
            get().activeLayerIds,
            target.pages[validIndex].layers
          ),
          userGuides: JSON.parse(JSON.stringify(target.userGuides)),
          canvasWidth: target.canvasWidth,
          canvasHeight: target.canvasHeight,
        });
      },

      canUndo: () => get().historyPast.length > 0,
      canRedo: () => get().historyFuture.length > 0,
    };
  });
