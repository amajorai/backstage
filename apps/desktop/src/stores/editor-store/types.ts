// What an open image holds: its layers, pages, tools and undo history.
import type { StoreApi } from "zustand";
import type {
  AlignEdge,
  DistributeAxis,
  DistributeMode,
} from "@/lib/layer-arrange";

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
  activeTool: EditorTool;
  canvasWidth: number;
  canvasHeight: number;
  brushSize: number;
  brushColor: string;
  brushOpacity: number;
  magicSelectTolerance: number;
  historyPast: HistoryEntry[];
  historyFuture: HistoryEntry[];
  historyIndex: number;
  showRulers: boolean;
  showGrid: boolean;
  userGuides: Guides;
  savedHistoryIndex: number;
}

export interface Page {
  id: string;
  layers: Layer[];
}

export type EditorTool =
  | "select"
  | "text"
  | "rect"
  | "ellipse"
  | "brush"
  | "eraser"
  | "crop"
  | "eyedropper"
  | "magic-select";

export interface Guides {
  h: number[];
  v: number[];
}

/** One undo step: the state to go back (or forward) to, and what it undoes. */
export interface HistoryEntry {
  canvasHeight: number;
  canvasWidth: number;
  /** The `historyIndex` of this state; missing in older snapshots. */
  historyIndex?: number;
  label: string;
  pages: Page[];
  userGuides: Guides;
}

export interface EditorState {
  // Multi-page support
  pages: Page[];
  activePageIndex: number;
  // Legacy support & convenience (always reflects active page layers)
  layers: Layer[];

  activeLayerIds: string[];
  activeTool: EditorTool;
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
  historyPast: HistoryEntry[];
  historyFuture: HistoryEntry[];
  // Names the current state for unsaved-changes tracking: a state keeps its
  // number through undo and redo, and a new edit never gets a used one
  historyIndex: number;
  clipboard: Layer[];
  // View toggles
  showRulers: boolean;
  showGrid: boolean;
  userGuides: Guides;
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
  setActiveTool: (tool: EditorTool) => void;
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
  /**
   * Text being typed in a layer: unsaved from the first letter, and one undo
   * step for all of it, until `endTyping` or another step.
   */
  typeText: (layerId: string, text: string) => void;
  /** Ends the step of `typeText`; without a change there is no step. */
  endTyping: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  jumpToHistory: (panelIndex: number) => void;
  // Internal helper to sync state
  _syncLayers: (pages: Page[], activeIndex: number) => void;
  resetHistoryIndex: (index: number) => void;
}

export type EditorStore = StoreApi<EditorState>;
export type EditorSet = EditorStore["setState"];
export type EditorGet = EditorStore["getState"];
