import Konva from "konva";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Circle,
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Stage,
  Transformer,
} from "react-konva";
import { sileo } from "sileo";
import {
  renderAnimatedImageLayer,
  renderDrawLayer,
  renderImageLayer,
  renderShapeLayer,
  renderSvgLayer,
  renderTextLayer,
} from "@/components/editor/layer-renderers";
import { dragEndPositions } from "@/lib/drag-commit";
import { getLayerBitmapMapping } from "@/lib/image-layer-mapping";
import type { SelectionSegments } from "@/lib/magic-select";
import { registerTextMeasurer } from "@/lib/text-measure";
import {
  type AnimatedImageLayer as AnimatedImageLayerType,
  type DrawLayer as DrawLayerType,
  type Layer as EditorLayer,
  type ImageLayer as ImageLayerType,
  type ShapeLayer as ShapeLayerType,
  type SvgLayer as SvgLayerType,
  type TextLayer as TextLayerType,
  useEditorStore,
} from "@/stores/use-editor-store";
import { isEditorTabActive } from "@/stores/use-tabs-store";

interface MagicSelection {
  mask: Uint8Array;
  segments: SelectionSegments;
  layerId: string;
  imgW: number;
  imgH: number;
  layerX: number;
  layerY: number;
  layerScaleX: number;
  layerScaleY: number;
}

interface ContextMenu {
  x: number;
  y: number;
  canvasX: number;
  canvasY: number;
  layerId: string | null;
}

interface KonvaCanvasProps {
  width: number;
  height: number;
  scale?: number;
  onExportRef?: React.MutableRefObject<(() => string) | null>;
  startPendingGuideRef?: React.MutableRefObject<
    ((type: "h" | "v") => void) | null
  >;
  workspaceWidth: number;
  workspaceHeight: number;
  showGrid?: boolean;
  panOffset?: { x: number; y: number };
  isDark?: boolean;
  /**
   * Extra zoom applied outside the Konva stage (e.g. a CSS `transform: scale()`
   * on a wrapping element). The stage renders at `scale`, then the browser
   * magnifies the result by `cssZoom`, so the true on-screen scale is
   * `scale * cssZoom`. Snap thresholds and guide widths must divide by it to
   * stay constant in screen pixels. Defaults to 1 (no external zoom).
   */
  cssZoom?: number;
}

const SNAP_THRESHOLD = 20;
const UI_COLOR = "oklch(0.685 0.169 237.323)";
// Canva-style alignment cue: a vivid magenta line drawn only across the span
// shared by the dragged element and whatever it is snapping to.
const SNAP_GUIDE_COLOR = "#ff2d6f";
const ROTATION_SNAPS_15 = Array.from({ length: 24 }, (_, i) => i * 15);

// Generic floor for resizing any layer (stage pixels / canvas units).
const MIN_LAYER_SIZE = 10;

// Per-node transformstart handler: intentionally empty, the Transformer pushes
// history once for the whole gesture (B25).
const noopTransformStart = (): void => undefined;

/**
 * Minimum wrap width (canvas units) for a text box. Canva-style: never let the
 * box collapse below roughly one character so the glyphs can't reflow into an
 * unusable thin column whose transformer handles overlap and can't be grabbed.
 * 1em comfortably fits a single character with breathing room.
 */
function minTextBoxWidth(fontSize: number): number {
  return Math.max(MIN_LAYER_SIZE, fontSize);
}

/** Returns the effective width/height of a layer. */
function getLayerDimensions(l: EditorLayer): { w: number; h: number } {
  if (l.type === "text") return { w: l.width ?? 300, h: 0 };
  if (l.type === "group") return { w: 0, h: 0 };
  return { w: l.width, h: l.height };
}

function parseSvgDimensions(
  svgString: string,
  fallbackW: number,
  fallbackH: number
): { w: number; h: number } {
  const vbMatch = svgString.match(
    /viewBox=["']\s*[\d.+-]+\s+[\d.+-]+\s+([\d.+-]+)\s+([\d.+-]+)/
  );
  if (vbMatch) {
    const w = Number.parseFloat(vbMatch[1]);
    const h = Number.parseFloat(vbMatch[2]);
    if (w > 0 && h > 0) return { w, h };
  }
  const wMatch = svgString.match(/\bwidth=["']([^"'%]+)["']/);
  const hMatch = svgString.match(/\bheight=["']([^"'%]+)["']/);
  if (wMatch && hMatch) {
    const w = Number.parseFloat(wMatch[1]);
    const h = Number.parseFloat(hMatch[1]);
    if (w > 0 && h > 0) return { w, h };
  }
  return { w: fallbackW, h: fallbackH };
}

function resolveClickedLayerId(target: Konva.Node): string {
  let node: Konva.Node | null = target;
  while (node && node.nodeType !== "Stage" && node.nodeType !== "Layer") {
    const id = node.id();
    if (id) return id;
    node = node.parent as Konva.Node | null;
  }
  return "";
}

interface SnapGuideLine {
  /** Position on the snap axis (x for a vertical line, y for a horizontal one). */
  pos: number;
  /** Start of the drawn segment on the perpendicular axis. */
  start: number;
  /** End of the drawn segment on the perpendicular axis. */
  end: number;
}

interface SnapGuides {
  vertical: SnapGuideLine[];
  horizontal: SnapGuideLine[];
}

/**
 * A potential snap target. `pos` is the coordinate aligned to; `rangeStart`
 * and `rangeEnd` are the perpendicular extent of the source element so the
 * rendered guide can span just the dragged element and the thing it snaps to.
 */
interface SnapCandidate {
  pos: number;
  rangeStart: number;
  rangeEnd: number;
}

interface SelectionBox {
  startX: number;
  startY: number;
  width: number;
  height: number;
}

interface PaintPreviewProps {
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  width: number;
  height: number;
  targetLayerId: string;
  // Mirror the target image's flip in the live preview (B46)
  flipH?: boolean;
  flipV?: boolean;
}

// Paint-target mapping from the layer's displayed local units to the paint
// canvas (the layer's bitmap at natural size) (B46)
interface PaintBitmapMapping {
  originX: number;
  originY: number;
  kx: number;
  ky: number;
  flipH: boolean;
  flipV: boolean;
  layerW: number;
  layerH: number;
}

const localToPaintBitmap = (
  p: { x: number; y: number },
  m: PaintBitmapMapping | null
): { x: number; y: number } => {
  if (!m) return p;
  const u = m.flipH ? m.layerW - p.x : p.x;
  const v = m.flipV ? m.layerH - p.y : p.y;
  return { x: m.originX + u * m.kx, y: m.originY + v * m.ky };
};

export function KonvaCanvas({
  width,
  height,
  scale = 1,
  onExportRef,
  startPendingGuideRef,
  workspaceWidth,
  workspaceHeight,
  showGrid = false,
  panOffset,
  isDark = true,
  cssZoom = 1,
}: KonvaCanvasProps) {
  const workspaceBg = isDark ? "#171717" : "#e5e5e5";
  const canvasBg = isDark ? "#262626" : "#d4d4d4";
  const inv = 1 / scale;
  // Canvas units per on-screen pixel, accounting for any external CSS zoom.
  // Use this (not `inv`) for anything that should stay a fixed screen size,
  // such as snap thresholds and guide stroke widths.
  const screenInv = inv / cssZoom;
  const offsetX = (workspaceWidth - width * scale) / 2 + (panOffset?.x ?? 0);
  const offsetY = (workspaceHeight - height * scale) / 2 + (panOffset?.y ?? 0);
  const toCanvasPos = (p: { x: number; y: number }) => ({
    x: (p.x - offsetX) / scale,
    y: (p.y - offsetY) / scale,
  });
  const stageRef = useRef<Konva.Stage>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const cornerHandlesGroupRef = useRef<Konva.Group>(null);
  const imageCache = useRef<Map<string, HTMLImageElement>>(new Map());
  // Prune decoded images no layer can show any more (B44): keep keys used by
  // the current pages and by every undo/redo entry (so undo never re-decodes),
  // drop the rest (old brush strokes, crops, intermediate SVG colours).
  const cachePages = useEditorStore((s) => s.pages);
  const cacheHistoryPast = useEditorStore((s) => s.historyPast);
  const cacheHistoryFuture = useEditorStore((s) => s.historyFuture);
  useEffect(() => {
    const keep = new Set<string>();
    const collect = (pageList: ReadonlyArray<{ layers: EditorLayer[] }>) => {
      for (const page of pageList) {
        for (const l of page.layers) {
          if (l.type === "image" || l.type === "draw") {
            keep.add(l.dataUrl);
          } else if (l.type === "animated-image") {
            for (const frame of l.frames) keep.add(frame);
          } else if (l.type === "svg") {
            // Same key as SvgLayerComponent in layer-renderers.tsx
            keep.add(`svg:${l.id}:${JSON.stringify(l.colorMap)}`);
          }
        }
      }
    };
    collect(cachePages);
    for (const entry of cacheHistoryPast) collect(entry.pages);
    for (const entry of cacheHistoryFuture) collect(entry.pages);
    for (const key of [...imageCache.current.keys()]) {
      if (!keep.has(key)) imageCache.current.delete(key);
    }
  }, [cachePages, cacheHistoryPast, cacheHistoryFuture]);
  // Real text sizes for align, distribute and the Position panel: text layers
  // store no height, Konva measures it after wrapping (lib/text-measure.ts)
  useEffect(
    () =>
      registerTextMeasurer((layer) => {
        const node = stageRef.current?.findOne(`#${layer.id}`);
        if (!node) return null;
        const textNode =
          node.getClassName() === "Text"
            ? (node as Konva.Text)
            : ((node as Konva.Group).findOne("Text") as Konva.Text | undefined);
        if (!textNode) return null;
        return { width: textNode.width(), height: textNode.height() };
      }),
    []
  );
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const [snapGuides, setSnapGuides] = useState<SnapGuides>({
    vertical: [],
    horizontal: [],
  });
  const [pendingGuideType, setPendingGuideType] = useState<"h" | "v" | null>(
    null
  );
  const pendingGuideHRef = useRef<HTMLDivElement>(null);
  const pendingGuideVRef = useRef<HTMLDivElement>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  // Layer id and text at the start of the current inline text edit (B26)
  const textEditStartRef = useRef<{ id: string; text: string } | null>(null);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);
  const [selectionBox, setSelectionBox] = useState<SelectionBox | null>(null);
  const justDragSelectedRef = useRef(false);
  const selectedNodesInitialPos = useRef<
    { id: string; x: number; y: number }[]
  >([]);
  const isCustomDragging = useRef(false);
  const customDragHasMoved = useRef(false);
  const customDragStartPointer = useRef<{ x: number; y: number } | null>(null);
  const customDragStartPositions = useRef<
    { id: string; x: number; y: number }[]
  >([]);
  const justFinishedCustomDragRef = useRef(false);
  const [contextMenu, setContextMenu] = useState<ContextMenu | null>(null);
  const altHeldRef = useRef(false);
  const shiftHeldRef = useRef(false);
  const [shiftHeld, setShiftHeld] = useState(false);

  // Crop tool state
  const cropRectNodeRef = useRef<Konva.Rect>(null);
  const cropTransformerRef = useRef<Konva.Transformer>(null);
  const overlayTopRef = useRef<Konva.Rect>(null);
  const overlayBottomRef = useRef<Konva.Rect>(null);
  const overlayLeftRef = useRef<Konva.Rect>(null);
  const overlayRightRef = useRef<Konva.Rect>(null);
  const [cropRect, setCropRect] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
    layerId: string;
  } | null>(null);

  // Brush painting refs and state
  const isPainting = useRef(false);
  const paintCanvas = useRef<HTMLCanvasElement | null>(null);
  const lastBrushPos = useRef<{ x: number; y: number } | null>(null);
  const paintPreviewNodeRef = useRef<Konva.Image | null>(null);
  const paintMappingRef = useRef<PaintBitmapMapping | null>(null);
  const brushCursorRef = useRef<HTMLDivElement>(null);
  const [paintPreviewProps, setPaintPreviewProps] =
    useState<PaintPreviewProps | null>(null);

  // Magic select state
  const [magicSelection, setMagicSelection] = useState<MagicSelection | null>(
    null
  );
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);

  // Lasso drag state
  const [isLassoing, setIsLassoing] = useState(false);
  const isLassoingRef = useRef(false);
  const lassoPointsRef = useRef<{ x: number; y: number }[]>([]);
  const lassoTargetLayerRef = useRef<ImageLayerType | null>(null);
  const lassoModifiersRef = useRef<{ add: boolean; sub: boolean }>({
    add: false,
    sub: false,
  });
  const lassoHandledRef = useRef(false);

  const {
    layers,
    activeLayerIds,
    activeTool,
    setActiveTool,
    setActiveLayers,
    toggleLayerSelection,
    updateLayer,
    addTextLayer,
    addShapeLayer,
    addImageLayer,
    addDrawLayer,
    removeLayer,
    addSvgLayer,
    copyLayers,
    pasteLayers,
    duplicateLayer,
    alignLayers,
    setLayerAsBackground,
    moveLayer,
    reorderLayers,
    pushHistory,
    brushSize,
    brushColor,
    brushOpacity,
    toggleRulers,
    toggleGrid,
    userGuides,
    addGuide,
    moveGuide,
    removeGuide,
  } = useEditorStore();

  // ── Crop tool logic ────────────────────────────────────────────────────────

  const activeLayersKey = activeLayerIds.join(",");
  useEffect(() => {
    if (activeTool !== "crop") {
      setCropRect(null);
      return;
    }
    const storeState = useEditorStore.getState();
    const layer = storeState.layers.find(
      (l) => activeLayerIds.includes(l.id) && l.type === "image"
    );
    if (!layer || layer.type !== "image") {
      setCropRect(null);
      return;
    }
    if (layer.rotation !== 0) {
      sileo.error({ title: "Reset image rotation before cropping" });
      setActiveTool("select");
      setCropRect(null);
      return;
    }
    setCropRect({
      x: layer.x,
      y: layer.y,
      width: layer.width * layer.scaleX,
      height: layer.height * layer.scaleY,
      layerId: layer.id,
    });
  }, [activeTool, activeLayersKey]);

  const updateOverlayFromNode = useCallback(() => {
    const node = cropRectNodeRef.current;
    if (!node) return;
    const nx = node.x();
    const ny = node.y();
    const nw = node.width() * node.scaleX();
    const nh = node.height() * node.scaleY();
    overlayTopRef.current?.height(10_000 + ny);
    overlayLeftRef.current?.setAttrs({ y: ny, width: 10_000 + nx, height: nh });
    overlayRightRef.current?.setAttrs({ x: nx + nw, y: ny, height: nh });
    overlayBottomRef.current?.setAttrs({ y: ny + nh });
    node.getLayer()?.batchDraw();
  }, []);

  const applyCrop = useCallback(() => {
    const node = cropRectNodeRef.current;
    if (!(node && cropRect)) return;
    const storeState = useEditorStore.getState();
    const layer = storeState.layers.find((l) => l.id === cropRect.layerId);
    if (!layer || layer.type !== "image") return;

    const cropX = node.x();
    const cropY = node.y();
    const cropW = node.width() * node.scaleX();
    const cropH = node.height() * node.scaleY();

    const imgLeft = layer.x;
    const imgTop = layer.y;
    const imgRight = layer.x + layer.width * layer.scaleX;
    const imgBottom = layer.y + layer.height * layer.scaleY;

    const clampedX = Math.max(cropX, imgLeft);
    const clampedY = Math.max(cropY, imgTop);
    const clampedRight = Math.min(cropX + cropW, imgRight);
    const clampedBottom = Math.min(cropY + cropH, imgBottom);
    const clampedW = clampedRight - clampedX;
    const clampedH = clampedBottom - clampedY;

    if (clampedW < 1 || clampedH < 1) {
      setCropRect(null);
      setActiveTool("select");
      return;
    }

    // Crop rect in the layer's displayed local units (before scale)
    const dispU0 = (clampedX - layer.x) / layer.scaleX;
    const dispV0 = (clampedY - layer.y) / layer.scaleY;
    const dispU1 = dispU0 + clampedW / layer.scaleX;
    const dispV1 = dispV0 + clampedH / layer.scaleY;
    const flipH = layer.flipHorizontal ?? false;
    const flipV = layer.flipVertical ?? false;
    // Undo the renderer's flip: displayed u shows bitmap-space (width - u)
    const u0 = flipH ? layer.width - dispU1 : dispU0;
    const u1 = flipH ? layer.width - dispU0 : dispU1;
    const v0 = flipV ? layer.height - dispV1 : dispV0;
    const v1 = flipV ? layer.height - dispV0 : dispV1;

    const doApply = (img: HTMLImageElement) => {
      const nw = img.naturalWidth || img.width;
      const nh = img.naturalHeight || img.height;
      // Layer units -> bitmap pixels (the layer is often shown smaller than
      // its bitmap; B21). Source rect is clamped to the bitmap.
      const map = getLayerBitmapMapping(layer, nw, nh);
      const bx0 = Math.max(0, map.originX + u0 * map.kx);
      const bx1 = Math.min(nw, map.originX + u1 * map.kx);
      const by0 = Math.max(0, map.originY + v0 * map.ky);
      const by1 = Math.min(nh, map.originY + v1 * map.ky);
      if (bx1 - bx0 < 1 || by1 - by0 < 1) {
        setCropRect(null);
        setActiveTool("select");
        return;
      }
      const canvas = document.createElement("canvas");
      // Keep the bitmap's own resolution, not the on-screen box size
      canvas.width = Math.max(1, Math.round(bx1 - bx0));
      canvas.height = Math.max(1, Math.round(by1 - by0));
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(
        img,
        bx0,
        by0,
        bx1 - bx0,
        by1 - by0,
        0,
        0,
        canvas.width,
        canvas.height
      );
      const newDataUrl = canvas.toDataURL("image/png");
      // Back to layer units so the on-canvas size and place stay the same
      const cu0 = (bx0 - map.originX) / map.kx;
      const cu1 = (bx1 - map.originX) / map.kx;
      const cv0 = (by0 - map.originY) / map.ky;
      const cv1 = (by1 - map.originY) / map.ky;
      const du0 = flipH ? layer.width - cu1 : cu0;
      const dv0 = flipV ? layer.height - cv1 : cv0;
      pushHistory("Crop");
      updateLayer(cropRect.layerId, {
        dataUrl: newDataUrl,
        x: layer.x + du0 * layer.scaleX,
        y: layer.y + dv0 * layer.scaleY,
        width: cu1 - cu0,
        height: cv1 - cv0,
      });
      setCropRect(null);
      setActiveTool("select");
    };

    const cached = imageCache.current.get(layer.dataUrl);
    if (cached?.complete) {
      doApply(cached);
    } else {
      const img = new window.Image();
      img.crossOrigin = "anonymous";
      img.onload = () => doApply(img);
      img.src = layer.dataUrl;
    }
  }, [cropRect, pushHistory, updateLayer, setActiveTool]);

  useEffect(() => {
    if (!cropRect) return;
    const handler = (e: KeyboardEvent) => {
      if (!isEditorTabActive()) return;
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "Enter") {
        e.preventDefault();
        applyCrop();
      } else if (e.key === "Escape") {
        e.preventDefault();
        setCropRect(null);
        setActiveTool("select");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [cropRect, applyCrop, setActiveTool]);

  useEffect(() => {
    if (!cropTransformerRef.current) return;
    if (cropRect && cropRectNodeRef.current) {
      cropTransformerRef.current.nodes([cropRectNodeRef.current]);
    } else {
      cropTransformerRef.current.nodes([]);
    }
    cropTransformerRef.current.getLayer()?.batchDraw();
  }, [cropRect]);

  // ── End crop tool logic ────────────────────────────────────────────────────

  const handleRemoveBackground = useCallback(
    async (layerId: string) => {
      const layer = layers.find((l) => l.id === layerId);
      if (!layer || layer.type !== "image") return;
      const toastId = sileo.show({
        title: "Removing background…",
        type: "loading",
        duration: null,
      }) as string;
      try {
        const { runBgRemovalPipeline } = await import(
          "@/lib/bg-removal-pipeline"
        );
        const result = await runBgRemovalPipeline(
          (layer as import("@/stores/use-editor-store").ImageLayer).dataUrl,
          (stage) =>
            sileo.show({
              title: stage,
              type: "loading",
              duration: null,
              id: toastId,
            } as any)
        );
        const img = new window.Image();
        img.onload = () => {
          addImageLayer(result.dataUrl, img.width, img.height);
          const newId = useEditorStore.getState().activeLayerIds[0];
          if (newId) {
            // Same on-canvas box as the source, not the bitmap's pixel size
            // (background removal keeps the source's aspect) (B13)
            const src = layer as ImageLayerType;
            updateLayer(newId, {
              x: src.x,
              y: src.y,
              width: src.width,
              height: src.height,
              rotation: src.rotation,
              scaleX: src.scaleX,
              scaleY: src.scaleY,
              ...(src.flipHorizontal ? { flipHorizontal: true } : {}),
              ...(src.flipVertical ? { flipVertical: true } : {}),
            });
          }
          const message =
            result.kind === "gemini-only"
              ? "Background replaced with color"
              : "Background removed";
          sileo.success({ title: message, id: toastId } as any);
        };
        img.src = result.dataUrl;
      } catch (error) {
        sileo.error({
          title:
            error instanceof Error
              ? error.message
              : "Failed to remove background",
          id: toastId,
        } as any);
      }
    },
    [layers, addImageLayer, updateLayer]
  );

  // Returns true when something was pasted from the OS clipboard, false when it
  // held nothing usable (plain text, no image), so the caller can fall back to
  // the internal layer clipboard (B22).
  const pasteFromOsClipboard = useCallback(
    async (offsetX?: number, offsetY?: number): Promise<boolean> => {
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          if (item.types.includes("image/svg+xml")) {
            const blob = await item.getType("image/svg+xml");
            const svgString = await blob.text();
            const { w, h } = parseSvgDimensions(svgString, width, height);
            addSvgLayer(svgString, w, h);
            const newId = useEditorStore.getState().activeLayerIds[0];
            if (newId) {
              updateLayer(newId, {
                x: offsetX ?? (width - w) / 2,
                y: offsetY ?? (height - h) / 2,
              });
            }
            return true;
          }
          if (item.types.includes("text/plain")) {
            const blob = await item.getType("text/plain");
            const text = await blob.text();
            const trimmed = text.trimStart();
            if (trimmed.startsWith("<svg") || trimmed.startsWith("<?xml")) {
              const { w, h } = parseSvgDimensions(text, width, height);
              addSvgLayer(text, w, h);
              const newId = useEditorStore.getState().activeLayerIds[0];
              if (newId) {
                updateLayer(newId, {
                  x: offsetX ?? (width - w) / 2,
                  y: offsetY ?? (height - h) / 2,
                });
              }
              return true;
            }
          }
          const imageType = item.types.find((t) => t.startsWith("image/"));
          if (!imageType) continue;
          const blob = await item.getType(imageType);
          // Match drag-drop import: register the pasted image as a project on
          // the home page, not just a canvas layer.
          const { useGalleryStore } = await import(
            "@/stores/use-gallery-store"
          );
          const url = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = () => {
            const dataUrl = (() => {
              const c = document.createElement("canvas");
              c.width = img.width;
              c.height = img.height;
              c.getContext("2d")?.drawImage(img, 0, 0);
              return c.toDataURL("image/png");
            })();
            URL.revokeObjectURL(url);
            void useGalleryStore
              .getState()
              .addThumbnail(dataUrl, "Pasted Image");
            addImageLayer(dataUrl, img.width, img.height);
            const newId = useEditorStore.getState().activeLayerIds[0];
            if (newId) {
              updateLayer(newId, {
                x: offsetX ?? width / 2 - img.width / 2,
                y: offsetY ?? height / 2 - img.height / 2,
              });
            }
          };
          img.src = url;
          return true;
        }
      } catch {
        // clipboard API not available or denied
      }
      return false;
    },
    [addImageLayer, addSvgLayer, updateLayer, width, height]
  );

  const handleSmartPaste = useCallback(
    async (offsetX?: number, offsetY?: number) => {
      // Check OS clipboard first — if it has content, it was the most recent copy action.
      // Only fall back to the internal layer clipboard when the OS clipboard is empty.
      let osClipboardHasContent = false;
      try {
        const items = await navigator.clipboard.read();
        osClipboardHasContent = items.length > 0;
      } catch {}

      // When the OS clipboard holds only something we cannot paste (plain
      // text, a URL), fall through to the internal layer clipboard (B22).
      if (
        osClipboardHasContent &&
        (await pasteFromOsClipboard(offsetX, offsetY))
      ) {
        return;
      }

      const state = useEditorStore.getState();
      let hasLayerClipboard =
        state.clipboard != null && state.clipboard.length > 0;
      if (!hasLayerClipboard) {
        try {
          const stored = localStorage.getItem("backstage:clipboard:v1");
          hasLayerClipboard = !!(
            stored && (JSON.parse(stored) as unknown[])?.length > 0
          );
        } catch {}
      }
      if (hasLayerClipboard) {
        pasteLayers();
      }
    },
    [pasteLayers, pasteFromOsClipboard]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      altHeldRef.current = e.altKey;
      shiftHeldRef.current = e.shiftKey;
      setShiftHeld(e.shiftKey);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    };
  }, []);

  useEffect(() => {
    const handleViewShortcuts = (e: KeyboardEvent) => {
      if (!isEditorTabActive()) return;
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.shiftKey && (e.key === "r" || e.key === "R")) {
        e.preventDefault();
        toggleRulers();
      }
      if (e.shiftKey && (e.key === "g" || e.key === "G")) {
        e.preventDefault();
        toggleGrid();
      }
    };
    window.addEventListener("keydown", handleViewShortcuts);
    return () => window.removeEventListener("keydown", handleViewShortcuts);
  }, [toggleRulers, toggleGrid]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isV = e.key === "v" || e.key === "V";
      if (!(isV && (e.ctrlKey || e.metaKey))) return;
      if (!isEditorTabActive()) return;
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      e.preventDefault();
      handleSmartPaste();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleSmartPaste]);

  useEffect(() => {
    const handleBrushShortcuts = (e: KeyboardEvent) => {
      const {
        activeTool,
        brushSize,
        brushOpacity,
        setBrushSize,
        setBrushOpacity,
      } = useEditorStore.getState();
      if (activeTool !== "brush" && activeTool !== "eraser") return;
      if (!isEditorTabActive()) return;
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      if (e.key === "[" && !e.shiftKey) {
        e.preventDefault();
        const next = Math.max(1, brushSize - 5);
        setBrushSize(next);
        sileo.show({
          title: `Brush size: ${next}px`,
          duration: 1000,
          id: "brush-size",
        } as any);
      } else if (e.key === "]" && !e.shiftKey) {
        e.preventDefault();
        const next = Math.min(200, brushSize + 5);
        setBrushSize(next);
        sileo.show({
          title: `Brush size: ${next}px`,
          duration: 1000,
          id: "brush-size",
        } as any);
      } else if (e.key === "{") {
        e.preventDefault();
        const next = Math.max(
          0.01,
          Math.round((brushOpacity - 0.1) * 100) / 100
        );
        setBrushOpacity(next);
        sileo.show({
          title: `Opacity: ${Math.round(next * 100)}%`,
          duration: 1000,
          id: "brush-opacity",
        } as any);
      } else if (e.key === "}") {
        e.preventDefault();
        const next = Math.min(1, Math.round((brushOpacity + 0.1) * 100) / 100);
        setBrushOpacity(next);
        sileo.show({
          title: `Opacity: ${Math.round(next * 100)}%`,
          duration: 1000,
          id: "brush-opacity",
        } as any);
      }
    };
    window.addEventListener("keydown", handleBrushShortcuts);
    return () => window.removeEventListener("keydown", handleBrushShortcuts);
  }, []);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [contextMenu]);

  const handleTextDblClick = useCallback(
    (id: string) => {
      setActiveLayers([id]);
      // Remember the text before editing so the edit becomes one undo step
      // that goes back to exactly this text (B26).
      const startLayer = useEditorStore
        .getState()
        .layers.find((l) => l.id === id);
      textEditStartRef.current = {
        id,
        text: startLayer?.type === "text" ? startLayer.text : "",
      };
      setEditingId(id);
      setTimeout(() => {
        if (textAreaRef.current) {
          textAreaRef.current.focus();
          textAreaRef.current.select();
        }
      }, 10);
    },
    [setActiveLayers]
  );

  // Ends a text edit (blur, Shift+Enter, Escape). Keystrokes are written to the
  // store without history; here, if the text changed, the pre-edit text is put
  // back for a moment so pushHistory snapshots the state BEFORE the edit, then
  // the typed text is re-applied. Unchanged text adds no history entry.
  // Idempotent: the ref is cleared on the first call.
  const finishTextEdit = useCallback(() => {
    setEditingId(null);
    const start = textEditStartRef.current;
    textEditStartRef.current = null;
    if (!start) return;
    const current = useEditorStore
      .getState()
      .layers.find((l) => l.id === start.id);
    if (!current || current.type !== "text" || current.text === start.text) {
      return;
    }
    const finalText = current.text;
    updateLayer(start.id, { text: start.text });
    pushHistory("Edit Text");
    updateLayer(start.id, { text: finalText });
  }, [pushHistory, updateLayer]);

  const handleTextBlur = finishTextEdit;

  // Wire up startPendingGuideRef so ImageEditor rulers can trigger guide creation
  useEffect(() => {
    if (startPendingGuideRef) {
      startPendingGuideRef.current = setPendingGuideType;
    }
  });

  useEffect(() => {
    if (!pendingGuideType) return;

    const buildHSnapPoints = (): number[] => {
      const pts = [0, height, height / 2, ...userGuides.h];
      const activeSet = new Set(activeLayerIds);
      for (const l of layers) {
        if (activeSet.has(l.id) || !l.visible) continue;
        const { h: lh } = getLayerDimensions(l);
        const scaledLh = lh * l.scaleY;
        pts.push(l.y, l.y + scaledLh, l.y + scaledLh / 2);
      }
      return pts;
    };

    const buildVSnapPoints = (): number[] => {
      const pts = [0, width, width / 2, ...userGuides.v];
      const activeSet = new Set(activeLayerIds);
      for (const l of layers) {
        if (activeSet.has(l.id) || !l.visible) continue;
        const { w: lw } = getLayerDimensions(l);
        const scaledLw = lw * l.scaleX;
        pts.push(l.x, l.x + scaledLw, l.x + scaledLw / 2);
      }
      return pts;
    };

    const snapToNearest = (canvasPos: number, points: number[]): number => {
      const threshold = SNAP_THRESHOLD * screenInv;
      let best = threshold;
      let snapped = canvasPos;
      for (const p of points) {
        const d = Math.abs(canvasPos - p);
        if (d < best) {
          best = d;
          snapped = p;
        }
      }
      return snapped;
    };

    const handleMouseMove = (e: MouseEvent) => {
      const container = stageContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (pendingGuideType === "h") {
        const rawPos = e.clientY - rect.top;
        const canvasY = (rawPos - offsetY) / scale;
        const snappedY = snapToNearest(canvasY, buildHSnapPoints());
        const pos = snappedY * scale + offsetY;
        const div = pendingGuideHRef.current;
        if (div) {
          div.style.top = `${pos}px`;
          div.style.display =
            pos >= 0 && pos <= workspaceHeight ? "block" : "none";
        }
      } else {
        const rawPos = e.clientX - rect.left;
        const canvasX = (rawPos - offsetX) / scale;
        const snappedX = snapToNearest(canvasX, buildVSnapPoints());
        const pos = snappedX * scale + offsetX;
        const div = pendingGuideVRef.current;
        if (div) {
          div.style.left = `${pos}px`;
          div.style.display =
            pos >= 0 && pos <= workspaceWidth ? "block" : "none";
        }
      }
    };
    const handleMouseUp = (e: MouseEvent) => {
      const container = stageContainerRef.current;
      if (container) {
        const rect = container.getBoundingClientRect();
        if (pendingGuideType === "h") {
          const rawPos = e.clientY - rect.top;
          if (rawPos >= 0 && rawPos <= workspaceHeight) {
            const canvasY = (rawPos - offsetY) / scale;
            const snappedY = snapToNearest(canvasY, buildHSnapPoints());
            if (snappedY >= -height && snappedY <= height * 2)
              addGuide("h", snappedY);
          }
          if (pendingGuideHRef.current)
            pendingGuideHRef.current.style.display = "none";
        } else {
          const rawPos = e.clientX - rect.left;
          if (rawPos >= 0 && rawPos <= workspaceWidth) {
            const canvasX = (rawPos - offsetX) / scale;
            const snappedX = snapToNearest(canvasX, buildVSnapPoints());
            if (snappedX >= -width && snappedX <= width * 2)
              addGuide("v", snappedX);
          }
          if (pendingGuideVRef.current)
            pendingGuideVRef.current.style.display = "none";
        }
      }
      setPendingGuideType(null);
    };
    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [
    pendingGuideType,
    width,
    height,
    workspaceWidth,
    workspaceHeight,
    offsetX,
    offsetY,
    scale,
    screenInv,
    layers,
    activeLayerIds,
    userGuides,
    addGuide,
  ]);

  const editingLayer = layers.find((l) => l.id === editingId) as
    | TextLayerType
    | undefined;

  useEffect(() => {
    if (onExportRef) {
      onExportRef.current = () => {
        if (!stageRef.current) {
          throw new Error("Canvas not ready");
        }
        transformerRef.current?.hide();
        cornerHandlesGroupRef.current?.hide();
        const dataUrl = stageRef.current.toDataURL({
          pixelRatio: 1 / scale,
          x: offsetX,
          y: offsetY,
          width: width * scale,
          height: height * scale,
        });
        transformerRef.current?.show();
        cornerHandlesGroupRef.current?.show();
        return dataUrl;
      };
    }
  }, [onExportRef, scale, offsetX, offsetY, width, height]);

  useEffect(() => {
    if (!(transformerRef.current && stageRef.current)) {
      return;
    }

    if (editingId) {
      transformerRef.current.nodes([]);
      return;
    }

    if (activeTool === "select") {
      const selectedNodes = activeLayerIds
        .map((id) => stageRef.current?.findOne(`#${id}`))
        .filter((node): node is Konva.Node => !!node);
      transformerRef.current.nodes(selectedNodes);
    } else {
      transformerRef.current.nodes([]);
    }
    transformerRef.current.getLayer()?.batchDraw();
  }, [activeLayerIds, activeTool, editingId]);

  // Keep corner-radius handle Group in sync with its target layer node.
  // We do this imperatively (like Konva's Transformer) so position stays
  // correct even during drag, without needing React state updates.
  useEffect(() => {
    const stage = stageRef.current;
    const handlesGroup = cornerHandlesGroupRef.current;
    if (!(stage && handlesGroup) || activeLayerIds.length !== 1) return;

    const layerId = activeLayerIds[0];
    const targetNode = stage.findOne<Konva.Node>(`#${layerId}`);
    if (!targetNode) return;

    const sync = () => {
      handlesGroup.x(targetNode.x());
      handlesGroup.y(targetNode.y());
      handlesGroup.rotation(targetNode.rotation());
      handlesGroup.scaleX(targetNode.scaleX());
      handlesGroup.scaleY(targetNode.scaleY());
      handlesGroup.getLayer()?.batchDraw();
    };

    sync();
    targetNode.on("dragmove.ch transform.ch", sync);
    return () => {
      targetNode.off("dragmove.ch transform.ch");
    };
  });

  // Update canvas cursor for brush/eraser/magic-select tools
  useEffect(() => {
    const container = stageRef.current?.container();
    if (!container) return;
    if (activeTool === "brush" || activeTool === "eraser") {
      container.style.cursor = "none";
    } else if (activeTool === "eyedropper" || activeTool === "magic-select") {
      container.style.cursor = "crosshair";
    } else {
      container.style.cursor = "";
    }
  }, [activeTool]);

  // Clear magic selection and lasso state when switching away from magic-select tool
  useEffect(() => {
    if (activeTool !== "magic-select") {
      setMagicSelection(null);
      isLassoingRef.current = false;
      setIsLassoing(false);
      lassoPointsRef.current = [];
      lassoTargetLayerRef.current = null;
    }
  }, [activeTool]);

  // Marching ants animation + live lasso outline
  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    if (!(magicSelection || isLassoing)) {
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    let rafId = 0;
    let cancelled = false;
    let dashOffset = 0;
    const sel = magicSelection;

    // screen pixels per image pixel — used to scale dash sizes with zoom
    const pixelSize = sel
      ? Math.sqrt(Math.abs(sel.layerScaleX * sel.layerScaleY)) * scale
      : scale;
    const dashPeriod = 10 * pixelSize;
    const dashInc = 0.4 * pixelSize;

    const toScreenX = sel
      ? (x: number) => (sel.layerX + x * sel.layerScaleX) * scale + offsetX
      : () => 0;
    const toScreenY = sel
      ? (y: number) => (sel.layerY + y * sel.layerScaleY) * scale + offsetY
      : () => 0;

    import("@/lib/magic-select").then(({ drawMarchingAnts }) => {
      if (cancelled) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const animate = () => {
        if (cancelled) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (sel) {
          drawMarchingAnts(
            ctx,
            sel.segments,
            dashOffset,
            toScreenX,
            toScreenY,
            pixelSize
          );
        }

        // Draw live lasso outline
        const tl = lassoTargetLayerRef.current;
        const pts = lassoPointsRef.current;
        if (isLassoing && tl && pts.length > 1) {
          const lPx = Math.sqrt(Math.abs(tl.scaleX * tl.scaleY)) * scale;
          const lDash = Math.max(2, 4 * lPx);
          const lsx = (x: number) => (tl.x + x * tl.scaleX) * scale + offsetX;
          const lsy = (y: number) => (tl.y + y * tl.scaleY) * scale + offsetY;
          ctx.save();
          ctx.lineWidth = Math.max(1, lPx);
          for (let pass = 0; pass < 2; pass++) {
            ctx.setLineDash([lDash, lDash]);
            ctx.lineDashOffset =
              pass === 0 ? -dashOffset : -(dashOffset + lDash);
            ctx.strokeStyle = pass === 0 ? "#fff" : "#000";
            ctx.beginPath();
            ctx.moveTo(lsx(pts[0].x), lsy(pts[0].y));
            for (let i = 1; i < pts.length; i++) {
              ctx.lineTo(lsx(pts[i].x), lsy(pts[i].y));
            }
            ctx.lineTo(lsx(pts[0].x), lsy(pts[0].y));
            ctx.stroke();
          }
          ctx.restore();
        }

        dashOffset = (dashOffset + dashInc) % dashPeriod;
        rafId = requestAnimationFrame(animate);
      };
      rafId = requestAnimationFrame(animate);
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [magicSelection, isLassoing, scale, offsetX, offsetY]);

  // Magic select keyboard: Delete → erase, Escape/Ctrl+D → deselect
  useEffect(() => {
    if (!magicSelection) return;
    const handler = (e: KeyboardEvent) => {
      if (!isEditorTabActive()) return;
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      const isCtrlOrMeta = e.ctrlKey || e.metaKey;
      if (e.key === "Escape" || (isCtrlOrMeta && e.key.toLowerCase() === "d")) {
        e.preventDefault();
        setMagicSelection(null);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        const {
          layers: ls,
          pushHistory: ph,
          updateLayer: ul,
        } = useEditorStore.getState();
        const layer = ls.find((l) => l.id === magicSelection.layerId);
        if (!layer || layer.type !== "image") return;
        import("@/lib/magic-select").then(({ eraseSelectedPixels }) => {
          eraseSelectedPixels(
            layer.dataUrl,
            magicSelection.mask,
            magicSelection.imgW,
            magicSelection.imgH
          ).then((newDataUrl) => {
            ph("Magic Erase");
            ul(magicSelection.layerId, { dataUrl: newDataUrl });
            setMagicSelection(null);
          });
        });
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [magicSelection]);

  type BoundBox = {
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
  };
  const snapBoundBoxFunc = useCallback(
    (oldBox: BoundBox, newBox: BoundBox) => {
      // A single text layer gets a font-relative width floor (in stage pixels)
      // so a width-only drag can't collapse it into a degenerate thin column.
      // Other layers (and the box height) keep the generic small floor.
      const soleTextLayer =
        activeLayerIds.length === 1
          ? layers.find((l) => l.id === activeLayerIds[0] && l.type === "text")
          : undefined;
      const minWidth = soleTextLayer
        ? minTextBoxWidth((soleTextLayer as TextLayerType).fontSize) * scale
        : MIN_LAYER_SIZE;
      if (newBox.width < minWidth || newBox.height < MIN_LAYER_SIZE)
        return oldBox;
      // Pure rotation — no size change — skip position snapping entirely
      const widthChanged = Math.abs(newBox.width - oldBox.width) > 0.5;
      const heightChanged = Math.abs(newBox.height - oldBox.height) > 0.5;
      if (!(widthChanged || heightChanged)) return newBox;
      if (
        Math.abs(newBox.rotation % 90) > 1 &&
        Math.abs(newBox.rotation % 90) < 89
      )
        return newBox;

      // Alt = resize from center: double the delta and keep the center fixed.
      // Compute workBox from the transformer's newBox; snap operates on workBox.
      const δW = newBox.width - oldBox.width;
      const δH = newBox.height - oldBox.height;
      const isAlt = altHeldRef.current;
      const workBox: BoundBox = isAlt
        ? {
            x: oldBox.x - δW,
            y: oldBox.y - δH,
            width: oldBox.width + 2 * δW,
            height: oldBox.height + 2 * δH,
            rotation: newBox.rotation,
          }
        : newBox;

      const newLeft = workBox.x;
      const newRight = workBox.x + workBox.width;
      const newTop = workBox.y;
      const newBottom = workBox.y + workBox.height;

      // When alt held, snap only the primary dragged edge (detected from original
      // newBox) so we don't snap both mirrored edges simultaneously.
      const origLeftMoved = Math.abs(newBox.x - oldBox.x) > 0.01;
      const origRightMoved =
        Math.abs(newBox.x + newBox.width - (oldBox.x + oldBox.width)) > 0.01;
      const origTopMoved = Math.abs(newBox.y - oldBox.y) > 0.01;
      const origBottomMoved =
        Math.abs(newBox.y + newBox.height - (oldBox.y + oldBox.height)) > 0.01;

      const leftMoving = isAlt
        ? origLeftMoved
        : Math.abs(newLeft - oldBox.x) > 0.01;
      const rightMoving = isAlt
        ? origRightMoved
        : Math.abs(newRight - (oldBox.x + oldBox.width)) > 0.01;
      const topMoving = isAlt
        ? origTopMoved
        : Math.abs(newTop - oldBox.y) > 0.01;
      const bottomMoving = isAlt
        ? origBottomMoved
        : Math.abs(newBottom - (oldBox.y + oldBox.height)) > 0.01;

      let { x, y, rotation } = workBox;
      let w = workBox.width;
      let h = workBox.height;

      // boundBoxFunc receives absolute stage-pixel coords, so convert canvas
      // snap points (canvas units) → stage pixels before comparing. The
      // threshold is in stage pixels; divide by cssZoom so the snap zone stays
      // a fixed size on screen when an external CSS zoom is applied.
      const threshold = SNAP_THRESHOLD / cssZoom;
      const activeSet = new Set(activeLayerIds);
      const layerVCanvas: number[] = [];
      const layerHCanvas: number[] = [];
      for (const l of layers) {
        if (activeSet.has(l.id) || !l.visible) continue;
        const { w: lw, h: lh } = getLayerDimensions(l);
        const scaledLw = lw * l.scaleX;
        const scaledLh = lh * l.scaleY;
        layerVCanvas.push(l.x, l.x + scaledLw, l.x + scaledLw / 2);
        layerHCanvas.push(l.y, l.y + scaledLh, l.y + scaledLh / 2);
      }
      const vPoints = [
        0,
        width,
        width / 2,
        ...userGuides.v,
        ...layerVCanvas,
      ].map((p) => p * scale + offsetX);
      if (leftMoving) {
        let best = threshold;
        for (const p of vPoints) {
          const d = Math.abs(newLeft - p);
          if (d < best) {
            best = d;
            x = p;
            w = newRight - p;
          }
        }
      } else if (rightMoving) {
        let best = threshold;
        for (const p of vPoints) {
          const d = Math.abs(newRight - p);
          if (d < best) {
            best = d;
            w = p - x;
          }
        }
      }

      const hPoints = [
        0,
        height,
        height / 2,
        ...userGuides.h,
        ...layerHCanvas,
      ].map((p) => p * scale + offsetY);
      if (topMoving) {
        let best = threshold;
        for (const p of hPoints) {
          const d = Math.abs(newTop - p);
          if (d < best) {
            best = d;
            y = p;
            h = newBottom - p;
          }
        }
      } else if (bottomMoving) {
        let best = threshold;
        for (const p of hPoints) {
          const d = Math.abs(newBottom - p);
          if (d < best) {
            best = d;
            h = p - y;
          }
        }
      }

      // If transformer enforced an aspect ratio (keepRatio / shift-drag corner),
      // the incoming newBox already has the correct ratio. After snapping axes
      // independently that ratio breaks, so re-enforce it here.
      const originalRatio = oldBox.width / oldBox.height;
      const incomingRatio = workBox.width / workBox.height;
      if (Math.abs(incomingRatio - originalRatio) < 0.001) {
        const xChange = Math.abs(w - workBox.width);
        const yChange = Math.abs(h - workBox.height);
        if (xChange >= yChange) {
          const clampedH = w / originalRatio;
          if (topMoving) y = newBottom - clampedH;
          h = clampedH;
        } else {
          const clampedW = h * originalRatio;
          if (leftMoving) x = newRight - clampedW;
          w = clampedW;
        }
      }

      // Alt: after all snapping/ratio logic, re-center around the original center
      // so both sides always expand/contract symmetrically.
      if (isAlt) {
        const oldCx = oldBox.x + oldBox.width / 2;
        const oldCy = oldBox.y + oldBox.height / 2;
        x = oldCx - w / 2;
        y = oldCy - h / 2;
      }

      if (w < minWidth || h < MIN_LAYER_SIZE) return oldBox;
      return { x, y, width: w, height: h, rotation };
    },
    [
      width,
      height,
      userGuides,
      scale,
      offsetX,
      offsetY,
      cssZoom,
      layers,
      activeLayerIds,
    ]
  );

  const handleTransformerTransform = useCallback(() => {
    const tr = transformerRef.current;
    if (!tr) return;
    // getClientRect() returns absolute stage-pixel coords, but the snap points
    // below (0, width, layer positions, …) are in canvas units. Convert the box
    // to canvas units so the comparison is meaningful at any zoom/pan — without
    // this the guides only lined up at scale=1 with no pan.
    const box = tr.getClientRect();
    const left = (box.x - offsetX) / scale;
    const right = (box.x + box.width - offsetX) / scale;
    const top = (box.y - offsetY) / scale;
    const bottom = (box.y + box.height - offsetY) / scale;
    const cx = (left + right) / 2;
    const cy = (top + bottom) / 2;

    const threshold = SNAP_THRESHOLD * screenInv;
    const guides: SnapGuides = { vertical: [], horizontal: [] };
    const activeSet = new Set(activeLayerIds);
    const vCandidates: SnapCandidate[] = [
      { pos: 0, rangeStart: 0, rangeEnd: height },
      { pos: width, rangeStart: 0, rangeEnd: height },
      { pos: width / 2, rangeStart: 0, rangeEnd: height },
      ...userGuides.v.map((g) => ({ pos: g, rangeStart: 0, rangeEnd: height })),
    ];
    const hCandidates: SnapCandidate[] = [
      { pos: 0, rangeStart: 0, rangeEnd: width },
      { pos: height, rangeStart: 0, rangeEnd: width },
      { pos: height / 2, rangeStart: 0, rangeEnd: width },
      ...userGuides.h.map((g) => ({ pos: g, rangeStart: 0, rangeEnd: width })),
    ];
    for (const l of layers) {
      if (activeSet.has(l.id) || !l.visible) continue;
      const { w: lw, h: lh } = getLayerDimensions(l);
      const lLeft = l.x;
      const lRight = l.x + lw * l.scaleX;
      const lTop = l.y;
      const lBottom = l.y + lh * l.scaleY;
      vCandidates.push(
        { pos: lLeft, rangeStart: lTop, rangeEnd: lBottom },
        { pos: lRight, rangeStart: lTop, rangeEnd: lBottom },
        { pos: (lLeft + lRight) / 2, rangeStart: lTop, rangeEnd: lBottom }
      );
      hCandidates.push(
        { pos: lTop, rangeStart: lLeft, rangeEnd: lRight },
        { pos: lBottom, rangeStart: lLeft, rangeEnd: lRight },
        { pos: (lTop + lBottom) / 2, rangeStart: lLeft, rangeEnd: lRight }
      );
    }
    let bestX = threshold;
    let bestV: SnapCandidate | null = null;
    for (const c of vCandidates) {
      for (const edge of [left, right, cx]) {
        const d = Math.abs(edge - c.pos);
        if (d < bestX) {
          bestX = d;
          bestV = c;
        }
      }
    }
    if (bestV) {
      guides.vertical = [
        {
          pos: bestV.pos,
          start: Math.min(top, bestV.rangeStart),
          end: Math.max(bottom, bestV.rangeEnd),
        },
      ];
    }
    let bestY = threshold;
    let bestH: SnapCandidate | null = null;
    for (const c of hCandidates) {
      for (const edge of [top, bottom, cy]) {
        const d = Math.abs(edge - c.pos);
        if (d < bestY) {
          bestY = d;
          bestH = c;
        }
      }
    }
    if (bestH) {
      guides.horizontal = [
        {
          pos: bestH.pos,
          start: Math.min(left, bestH.rangeStart),
          end: Math.max(right, bestH.rangeEnd),
        },
      ];
    }
    setSnapGuides(guides);
  }, [
    width,
    height,
    userGuides,
    scale,
    offsetX,
    offsetY,
    screenInv,
    layers,
    activeLayerIds,
  ]);

  const calculateSnap = useCallback(
    (node: Konva.Node) => {
      const layer = node.getLayer();
      const box = layer
        ? node.getClientRect({ relativeTo: layer })
        : node.getClientRect();
      const left = box.x;
      const right = box.x + box.width;
      const top = box.y;
      const bottom = box.y + box.height;
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;

      const guides: SnapGuides = { vertical: [], horizontal: [] };
      let snapDeltaX = 0;
      let snapDeltaY = 0;

      const threshold = SNAP_THRESHOLD * screenInv;
      const activeSet = new Set(activeLayerIds);
      const vCandidates: SnapCandidate[] = [
        { pos: 0, rangeStart: 0, rangeEnd: height },
        { pos: width, rangeStart: 0, rangeEnd: height },
        { pos: width / 2, rangeStart: 0, rangeEnd: height },
        ...userGuides.v.map((g) => ({
          pos: g,
          rangeStart: 0,
          rangeEnd: height,
        })),
      ];
      const hCandidates: SnapCandidate[] = [
        { pos: 0, rangeStart: 0, rangeEnd: width },
        { pos: height, rangeStart: 0, rangeEnd: width },
        { pos: height / 2, rangeStart: 0, rangeEnd: width },
        ...userGuides.h.map((g) => ({
          pos: g,
          rangeStart: 0,
          rangeEnd: width,
        })),
      ];
      for (const l of layers) {
        if (activeSet.has(l.id) || !l.visible) continue;
        const { w: lw, h: lh } = getLayerDimensions(l);
        const lLeft = l.x;
        const lRight = l.x + lw * l.scaleX;
        const lTop = l.y;
        const lBottom = l.y + lh * l.scaleY;
        vCandidates.push(
          { pos: lLeft, rangeStart: lTop, rangeEnd: lBottom },
          { pos: lRight, rangeStart: lTop, rangeEnd: lBottom },
          { pos: (lLeft + lRight) / 2, rangeStart: lTop, rangeEnd: lBottom }
        );
        hCandidates.push(
          { pos: lTop, rangeStart: lLeft, rangeEnd: lRight },
          { pos: lBottom, rangeStart: lLeft, rangeEnd: lRight },
          { pos: (lTop + lBottom) / 2, rangeStart: lLeft, rangeEnd: lRight }
        );
      }

      let bestX = threshold;
      let bestV: SnapCandidate | null = null;
      for (const c of vCandidates) {
        for (const [edge, delta] of [
          [left, c.pos - left],
          [right, c.pos - right],
          [cx, c.pos - cx],
        ] as [number, number][]) {
          const d = Math.abs(edge - c.pos);
          if (d < bestX) {
            bestX = d;
            snapDeltaX = delta;
            bestV = c;
          }
        }
      }
      if (bestV) {
        guides.vertical = [
          {
            pos: bestV.pos,
            start: Math.min(top, bestV.rangeStart),
            end: Math.max(bottom, bestV.rangeEnd),
          },
        ];
      }

      let bestY = threshold;
      let bestH: SnapCandidate | null = null;
      for (const c of hCandidates) {
        for (const [edge, delta] of [
          [top, c.pos - top],
          [bottom, c.pos - bottom],
          [cy, c.pos - cy],
        ] as [number, number][]) {
          const d = Math.abs(edge - c.pos);
          if (d < bestY) {
            bestY = d;
            snapDeltaY = delta;
            bestH = c;
          }
        }
      }
      if (bestH) {
        guides.horizontal = [
          {
            pos: bestH.pos,
            start: Math.min(left, bestH.rangeStart),
            end: Math.max(right, bestH.rangeEnd),
          },
        ];
      }

      return { snapDeltaX, snapDeltaY, guides };
    },
    [width, height, userGuides, screenInv, layers, activeLayerIds]
  );

  // ── Brush helpers ──────────────────────────────────────────────────────────

  const worldToLocal = useCallback(
    (
      px: number,
      py: number,
      layer: {
        x: number;
        y: number;
        rotation: number;
        scaleX: number;
        scaleY: number;
      }
    ) => {
      let lx = px - layer.x;
      let ly = py - layer.y;
      if (layer.rotation !== 0) {
        const rad = (-layer.rotation * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        [lx, ly] = [lx * cos - ly * sin, lx * sin + ly * cos];
      }
      return { x: lx / layer.scaleX, y: ly / layer.scaleY };
    },
    []
  );

  const applyBrushStroke = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      x1: number,
      y1: number,
      x2: number | null,
      y2: number | null,
      radius: number,
      isEraser: boolean
    ) => {
      ctx.save();
      ctx.globalAlpha = brushOpacity;
      ctx.globalCompositeOperation = isEraser
        ? "destination-out"
        : "source-over";
      ctx.strokeStyle = isEraser ? "rgba(0,0,0,1)" : brushColor;
      ctx.fillStyle = isEraser ? "rgba(0,0,0,1)" : brushColor;
      ctx.lineWidth = radius * 2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (x2 === null || y2 === null) {
        ctx.beginPath();
        ctx.arc(x1, y1, radius, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      ctx.restore();
    },
    [brushColor, brushOpacity]
  );

  const handleBrushMouseDown = useCallback(
    (_e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
      const stage = stageRef.current;
      const pos = stage?.getPointerPosition();
      if (!pos) return;

      const isEraser = activeTool === "eraser";
      const storeState = useEditorStore.getState();
      const activeId = storeState.activeLayerIds[0];
      const targetLayer = activeId
        ? (storeState.layers.find(
            (l) =>
              l.id === activeId &&
              !l.locked &&
              (l.type === "image" || l.type === "draw")
          ) as ImageLayerType | DrawLayerType | undefined)
        : undefined;

      if (!targetLayer && isEraser) return;

      let layerX = 0;
      let layerY = 0;
      let layerRotation = 0;
      let layerScaleX = 1;
      let layerScaleY = 1;
      let layerW: number;
      let layerH: number;
      let existingDataUrl: string | undefined;
      let targetLayerId: string;

      if (targetLayer) {
        targetLayerId = targetLayer.id;
        layerX = targetLayer.x;
        layerY = targetLayer.y;
        layerRotation = targetLayer.rotation;
        layerScaleX = targetLayer.scaleX;
        layerScaleY = targetLayer.scaleY;
        layerW = targetLayer.width;
        layerH = targetLayer.height;
        existingDataUrl = targetLayer.dataUrl;
      } else {
        targetLayerId = "__new__";
        layerW = width;
        layerH = height;
      }

      // Paint into the target's bitmap at its natural size, never into a
      // canvas the size of the on-screen box (B46).
      let sourceImg: HTMLImageElement | null = null;
      if (existingDataUrl) {
        const cached = imageCache.current.get(existingDataUrl);
        if (cached?.complete && cached.naturalWidth > 0) {
          sourceImg = cached;
        } else {
          const tmpImg = new window.Image();
          tmpImg.crossOrigin = "anonymous";
          tmpImg.src = existingDataUrl;
          if (tmpImg.complete && tmpImg.naturalWidth > 0) sourceImg = tmpImg;
        }
        if (!sourceImg) {
          // Not decoded yet: skip the stroke instead of replacing the
          // picture with an empty canvas.
          sileo.info({ title: "Image is still loading, try again" });
          return;
        }
      }

      let paintMapping: PaintBitmapMapping | null = null;
      let canvasW = layerW;
      let canvasH = layerH;
      if (targetLayer && sourceImg) {
        canvasW = sourceImg.naturalWidth;
        canvasH = sourceImg.naturalHeight;
        const m = getLayerBitmapMapping(targetLayer, canvasW, canvasH);
        paintMapping = {
          ...m,
          flipH:
            targetLayer.type === "image"
              ? (targetLayer.flipHorizontal ?? false)
              : false,
          flipV:
            targetLayer.type === "image"
              ? (targetLayer.flipVertical ?? false)
              : false,
          layerW,
          layerH,
        };
      }

      const canvas = document.createElement("canvas");
      canvas.width = canvasW;
      canvas.height = canvasH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      if (sourceImg) {
        ctx.drawImage(sourceImg, 0, 0);
      }

      paintCanvas.current = canvas;
      paintMappingRef.current = paintMapping;

      const cp0 = toCanvasPos(pos);
      const localPos = localToPaintBitmap(
        worldToLocal(cp0.x, cp0.y, {
          x: layerX,
          y: layerY,
          rotation: layerRotation,
          scaleX: layerScaleX,
          scaleY: layerScaleY,
        }),
        paintMapping
      );
      const avgScale = Math.sqrt(Math.abs(layerScaleX * layerScaleY));
      const bitmapScale = paintMapping
        ? Math.sqrt(Math.abs(paintMapping.kx * paintMapping.ky))
        : 1;
      const localRadius = Math.max(1, (brushSize / 2 / avgScale) * bitmapScale);

      applyBrushStroke(
        ctx,
        localPos.x,
        localPos.y,
        null,
        null,
        localRadius,
        isEraser
      );
      lastBrushPos.current = localPos;
      isPainting.current = true;

      setPaintPreviewProps({
        x: layerX,
        y: layerY,
        rotation: layerRotation,
        scaleX: layerScaleX,
        scaleY: layerScaleY,
        width: layerW,
        height: layerH,
        targetLayerId,
        flipH: paintMapping?.flipH ?? false,
        flipV: paintMapping?.flipV ?? false,
      });
    },
    [activeTool, width, height, brushSize, worldToLocal, applyBrushStroke]
  );

  const handleBrushMouseMove = useCallback(
    (_e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
      if (!(isPainting.current && paintCanvas.current && paintPreviewProps))
        return;

      const stage = stageRef.current;
      const pos = stage?.getPointerPosition();
      if (!pos) return;

      const isEraser = activeTool === "eraser";
      const ctx = paintCanvas.current.getContext("2d");
      if (!ctx) return;

      const cp1 = toCanvasPos(pos);
      const paintMapping = paintMappingRef.current;
      const localPos = localToPaintBitmap(
        worldToLocal(cp1.x, cp1.y, paintPreviewProps),
        paintMapping
      );
      const avgScale = Math.sqrt(
        Math.abs(paintPreviewProps.scaleX * paintPreviewProps.scaleY)
      );
      const bitmapScale = paintMapping
        ? Math.sqrt(Math.abs(paintMapping.kx * paintMapping.ky))
        : 1;
      const localRadius = Math.max(1, (brushSize / 2 / avgScale) * bitmapScale);

      applyBrushStroke(
        ctx,
        lastBrushPos.current?.x ?? localPos.x,
        lastBrushPos.current?.y ?? localPos.y,
        localPos.x,
        localPos.y,
        localRadius,
        isEraser
      );
      lastBrushPos.current = localPos;

      if (paintPreviewNodeRef.current) {
        paintPreviewNodeRef.current.getLayer()?.batchDraw();
      }
    },
    [activeTool, brushSize, worldToLocal, applyBrushStroke, paintPreviewProps]
  );

  const handleBrushMouseUp = useCallback(() => {
    if (!(isPainting.current && paintCanvas.current && paintPreviewProps))
      return;

    isPainting.current = false;
    const finalDataUrl = paintCanvas.current.toDataURL("image/png");
    const { targetLayerId, width: lw, height: lh } = paintPreviewProps;

    if (targetLayerId === "__new__") {
      addDrawLayer(finalDataUrl, lw, lh);
    } else {
      pushHistory("Draw");
      updateLayer(targetLayerId, { dataUrl: finalDataUrl });
    }

    paintCanvas.current = null;
    paintMappingRef.current = null;
    lastBrushPos.current = null;
    setPaintPreviewProps(null);
  }, [paintPreviewProps, addDrawLayer, updateLayer, pushHistory]);

  // ── Stage mouse handlers ───────────────────────────────────────────────────

  const handleStageMouseDown = (
    e: Konva.KonvaEventObject<MouseEvent | TouchEvent>
  ) => {
    if (activeTool === "crop") return;
    if (activeTool === "brush" || activeTool === "eraser") {
      handleBrushMouseDown(e);
      return;
    }
    if (activeTool === "magic-select") {
      const stage = e.target.getStage();
      const pos = stage?.getPointerPosition();
      if (!pos) return;
      const cp = toCanvasPos(pos);
      const { layers: ls } = useEditorStore.getState();
      const tl = [...ls].reverse().find((l) => {
        if (l.type !== "image" || !l.visible || l.locked) return false;
        return (
          cp.x >= l.x &&
          cp.x <= l.x + l.width * l.scaleX &&
          cp.y >= l.y &&
          cp.y <= l.y + l.height * l.scaleY
        );
      }) as ImageLayerType | undefined;
      if (tl) {
        const imgX = (cp.x - tl.x) / tl.scaleX;
        const imgY = (cp.y - tl.y) / tl.scaleY;
        lassoTargetLayerRef.current = tl;
        lassoPointsRef.current = [{ x: imgX, y: imgY }];
        lassoModifiersRef.current = {
          add: e.evt.shiftKey,
          sub: e.evt.altKey,
        };
        isLassoingRef.current = true;
        setIsLassoing(true);
      }
      return;
    }
    if (editingId || activeTool !== "select") return;

    const stage = e.target.getStage();
    const pos = stage?.getPointerPosition();
    if (!pos) return;

    // If the hit node is NOT an active layer, check if an active layer is at this
    // position so we can drag it even when something else is visually on top.
    const hitId = e.target === stage ? null : resolveClickedLayerId(e.target);
    const hitIsActive = hitId ? activeLayerIds.includes(hitId) : false;

    if (!hitIsActive && activeLayerIds.length > 0) {
      const activeAtPos = activeLayerIds.find((id) => {
        const node = stageRef.current?.findOne(`#${id}`);
        if (!node) return false;
        const rect = node.getClientRect({ relativeTo: stageRef.current! });
        return (
          pos.x >= rect.x &&
          pos.x <= rect.x + rect.width &&
          pos.y >= rect.y &&
          pos.y <= rect.y + rect.height
        );
      });

      if (activeAtPos) {
        pushHistory("Move");
        isCustomDragging.current = true;
        customDragHasMoved.current = false;
        customDragStartPointer.current = pos;
        customDragStartPositions.current = activeLayerIds.map((id) => {
          const layer = layers.find((l) => l.id === id);
          return { id, x: layer?.x ?? 0, y: layer?.y ?? 0 };
        });
        return;
      }
    }

    if (e.target === stage) {
      const cp2 = toCanvasPos(pos);
      setSelectionBox({
        startX: cp2.x,
        startY: cp2.y,
        width: 0,
        height: 0,
      });
      if (!(e.evt.shiftKey || e.evt.ctrlKey || e.evt.metaKey)) {
        setActiveLayers([]);
      }
    }
  };

  const handleStageMouseMove = (
    e: Konva.KonvaEventObject<MouseEvent | TouchEvent>
  ) => {
    if (activeTool === "brush" || activeTool === "eraser") {
      handleBrushMouseMove(e);
      return;
    }
    if (activeTool === "magic-select" && isLassoingRef.current) {
      const stage = e.target.getStage();
      const pos = stage?.getPointerPosition();
      if (!pos) return;
      const tl = lassoTargetLayerRef.current;
      if (!tl) return;
      const cp = toCanvasPos(pos);
      const imgX = Math.max(0, Math.min(tl.width, (cp.x - tl.x) / tl.scaleX));
      const imgY = Math.max(0, Math.min(tl.height, (cp.y - tl.y) / tl.scaleY));
      const pts = lassoPointsRef.current;
      const last = pts[pts.length - 1];
      const dx = imgX - last.x;
      const dy = imgY - last.y;
      // thin path: only add if moved ≥2px in image space
      if (dx * dx + dy * dy >= 4) {
        lassoPointsRef.current = [...pts, { x: imgX, y: imgY }];
      }
      return;
    }

    if (isCustomDragging.current && customDragStartPointer.current) {
      const stage = e.target.getStage();
      const pos = stage?.getPointerPosition();
      if (!pos) return;
      customDragHasMoved.current = true;
      const dx = pos.x - customDragStartPointer.current.x;
      const dy = pos.y - customDragStartPointer.current.y;

      customDragStartPositions.current.forEach(({ id, x, y }) => {
        const node = stageRef.current?.findOne(`#${id}`);
        if (node) {
          node.x(x + dx);
          node.y(y + dy);
        }
      });

      const firstId = customDragStartPositions.current[0]?.id;
      const firstNode = firstId
        ? stageRef.current?.findOne(`#${firstId}`)
        : null;
      if (firstNode) {
        const { snapDeltaX, snapDeltaY, guides } = calculateSnap(firstNode);
        if (snapDeltaX !== 0 || snapDeltaY !== 0) {
          customDragStartPositions.current.forEach(({ id }) => {
            const node = stageRef.current?.findOne(`#${id}`);
            if (node) {
              node.x(node.x() + snapDeltaX);
              node.y(node.y() + snapDeltaY);
            }
          });
        }
        setSnapGuides(guides);
      }

      stageRef.current?.batchDraw();
      return;
    }

    if (!selectionBox) return;

    const stage = e.target.getStage();
    const pos = stage?.getPointerPosition();
    if (!pos) return;

    const cp3 = toCanvasPos(pos);
    setSelectionBox((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        width: cp3.x - prev.startX,
        height: cp3.y - prev.startY,
      };
    });
  };

  const handleStageMouseUp = (
    e: Konva.KonvaEventObject<MouseEvent | TouchEvent>
  ) => {
    if (activeTool === "brush" || activeTool === "eraser") {
      handleBrushMouseUp();
      return;
    }
    if (activeTool === "magic-select" && isLassoingRef.current) {
      isLassoingRef.current = false;
      setIsLassoing(false);
      const tl = lassoTargetLayerRef.current;
      const pts = lassoPointsRef.current;
      lassoPointsRef.current = [];
      lassoTargetLayerRef.current = null;

      // If fewer than 5 points, treat as a plain click → let handleStageClick fire
      if (!tl || pts.length < 5) return;

      lassoHandledRef.current = true;
      const { sub } = lassoModifiersRef.current;

      import("@/lib/magic-select").then(
        ({
          fillPolygon,
          buildSelectionSegments,
          addToMask,
          subtractFromMask,
        }) => {
          const newFill = fillPolygon(pts, tl.width, tl.height);
          const existing =
            magicSelection?.layerId === tl.id ? magicSelection.mask : null;
          let mask = newFill;
          if (existing) {
            if (sub) mask = subtractFromMask(existing, newFill);
            else mask = addToMask(existing, newFill); // drag always extends selection
          }
          const segments = buildSelectionSegments(mask, tl.width, tl.height);
          setMagicSelection({
            mask,
            segments,
            layerId: tl.id,
            imgW: tl.width,
            imgH: tl.height,
            layerX: tl.x,
            layerY: tl.y,
            layerScaleX: tl.scaleX,
            layerScaleY: tl.scaleY,
          });
        }
      );
      return;
    }

    if (isCustomDragging.current) {
      isCustomDragging.current = false;
      setSnapGuides({ vertical: [], horizontal: [] });
      if (customDragHasMoved.current) {
        customDragStartPositions.current.forEach(({ id }) => {
          const node = stageRef.current?.findOne(`#${id}`);
          if (node) updateLayer(id, { x: node.x(), y: node.y() });
        });
      }
      customDragHasMoved.current = false;
      customDragStartPointer.current = null;
      customDragStartPositions.current = [];
      justFinishedCustomDragRef.current = true;
      return;
    }

    if (!selectionBox) return;

    const sb = selectionBox;
    setSelectionBox(null);

    if (Math.abs(sb.width) < 5 && Math.abs(sb.height) < 5) return;

    justDragSelectedRef.current = true;

    const stage = stageRef.current;
    if (!stage) return;

    const boxRect = {
      x: Math.min(sb.startX, sb.startX + sb.width),
      y: Math.min(sb.startY, sb.startY + sb.height),
      width: Math.abs(sb.width),
      height: Math.abs(sb.height),
    };

    // Convert canvas-coords boxRect to stage pixel coords for correct intersection
    const stagePxBox = {
      x: boxRect.x * scale + offsetX,
      y: boxRect.y * scale + offsetY,
      width: boxRect.width * scale,
      height: boxRect.height * scale,
    };

    const selectedIds: string[] = [];
    layers.forEach((layer) => {
      if (!layer.visible) return;
      const node = stage.findOne(`#${layer.id}`);
      if (node) {
        const nodeRect = node.getClientRect({ relativeTo: stage });
        if (Konva.Util.haveIntersection(stagePxBox, nodeRect)) {
          selectedIds.push(layer.id);
        }
      }
    });

    if (e.evt.shiftKey || e.evt.ctrlKey || e.evt.metaKey) {
      const newIds = Array.from(new Set([...activeLayerIds, ...selectedIds]));
      setActiveLayers(newIds);
    } else {
      setActiveLayers(selectedIds);
    }
  };

  const handleStageClick = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
      if (activeTool === "eyedropper") {
        const stage = e.target.getStage();
        const pos = stage?.getPointerPosition();
        if (!(pos && stage)) return;
        const dataUrl = stage.toDataURL({ pixelRatio: 1 });
        const img = new Image();
        img.onload = () => {
          const temp = document.createElement("canvas");
          temp.width = stage.width();
          temp.height = stage.height();
          const ctx = temp.getContext("2d");
          if (!ctx) return;
          ctx.drawImage(img, 0, 0);
          const pixel = ctx.getImageData(
            Math.round(pos.x),
            Math.round(pos.y),
            1,
            1
          ).data;
          const r = pixel[0].toString(16).padStart(2, "0");
          const g = pixel[1].toString(16).padStart(2, "0");
          const b = pixel[2].toString(16).padStart(2, "0");
          const hex = `#${r}${g}${b}`;
          const {
            setBrushColor: sbc,
            updateLayer: ul,
            activeLayerIds: aids,
            layers: ls,
            setActiveTool: sat,
          } = useEditorStore.getState();
          sbc(hex);
          const activeLayer = ls.find((l) => aids.includes(l.id));
          if (
            activeLayer &&
            (activeLayer.type === "text" || activeLayer.type === "shape")
          ) {
            ul(activeLayer.id, { fill: hex });
          }
          sat("select");
          sileo.success({ title: `Sampled: ${hex}`, duration: 2000 });
        };
        img.src = dataUrl;
        return;
      }
      if (activeTool === "magic-select") {
        if (lassoHandledRef.current) {
          lassoHandledRef.current = false;
          return;
        }
        const stage = e.target.getStage();
        const pos = stage?.getPointerPosition();
        if (!pos) return;
        const cp = toCanvasPos(pos);
        const { layers: ls, magicSelectTolerance: tol } =
          useEditorStore.getState();
        const isAdd = e.evt.shiftKey;
        const isSub = e.evt.altKey;

        const targetLayer = [...ls].reverse().find((l) => {
          if (l.type !== "image" || !l.visible || l.locked) return false;
          const lw = l.width * l.scaleX;
          const lh = l.height * l.scaleY;
          return (
            cp.x >= l.x && cp.x <= l.x + lw && cp.y >= l.y && cp.y <= l.y + lh
          );
        }) as ImageLayerType | undefined;

        if (!targetLayer) {
          setMagicSelection(null);
          return;
        }

        const imgX = (cp.x - targetLayer.x) / targetLayer.scaleX;
        const imgY = (cp.y - targetLayer.y) / targetLayer.scaleY;

        const doFill = (img: HTMLImageElement) => {
          import("@/lib/magic-select").then(
            ({
              floodFill,
              buildSelectionSegments,
              addToMask,
              subtractFromMask,
            }) => {
              const offscreen = document.createElement("canvas");
              offscreen.width = targetLayer.width;
              offscreen.height = targetLayer.height;
              const ctx = offscreen.getContext("2d");
              if (!ctx) return;
              ctx.drawImage(img, 0, 0, targetLayer.width, targetLayer.height);
              const imageData = ctx.getImageData(
                0,
                0,
                targetLayer.width,
                targetLayer.height
              );
              const newFill = floodFill(
                imageData.data,
                targetLayer.width,
                targetLayer.height,
                imgX,
                imgY,
                tol
              );

              // Merge with existing selection if same layer + modifier held
              const existing =
                magicSelection?.layerId === targetLayer.id
                  ? magicSelection.mask
                  : null;
              let mask = newFill;
              if (existing) {
                if (isAdd) mask = addToMask(existing, newFill);
                else if (isSub) mask = subtractFromMask(existing, newFill);
              }

              const segments = buildSelectionSegments(
                mask,
                targetLayer.width,
                targetLayer.height
              );
              setMagicSelection({
                mask,
                segments,
                layerId: targetLayer.id,
                imgW: targetLayer.width,
                imgH: targetLayer.height,
                layerX: targetLayer.x,
                layerY: targetLayer.y,
                layerScaleX: targetLayer.scaleX,
                layerScaleY: targetLayer.scaleY,
              });
            }
          );
        };

        const cached = imageCache.current.get(targetLayer.dataUrl);
        if (cached?.complete) {
          doFill(cached);
        } else {
          const img = new window.Image();
          img.crossOrigin = "anonymous";
          img.onload = () => {
            imageCache.current.set(targetLayer.dataUrl, img);
            doFill(img);
          };
          img.src = targetLayer.dataUrl;
        }
        return;
      }
      if (
        activeTool === "brush" ||
        activeTool === "eraser" ||
        activeTool === "crop"
      )
        return;
      if (justDragSelectedRef.current) {
        justDragSelectedRef.current = false;
        return;
      }
      if (editingId) return;

      if (e.target === e.target.getStage()) {
        if (activeTool === "text") {
          const pos = e.target.getStage()?.getPointerPosition();
          if (pos) {
            addTextLayer("Your Text");
            const newLayerId = useEditorStore.getState().activeLayerIds[0];
            if (newLayerId) {
              const cp4 = toCanvasPos(pos);
              updateLayer(newLayerId, { x: cp4.x, y: cp4.y });
            }
          }
        } else if (activeTool === "rect" || activeTool === "ellipse") {
          const pos = e.target.getStage()?.getPointerPosition();
          if (pos) {
            addShapeLayer(activeTool);
            const newLayerId = useEditorStore.getState().activeLayerIds[0];
            if (newLayerId) {
              const cp5 = toCanvasPos(pos);
              updateLayer(newLayerId, { x: cp5.x, y: cp5.y });
            }
          }
        } else {
          setActiveLayers([]);
        }
        return;
      }

      const clickedId = resolveClickedLayerId(e.target);
      if (clickedId) {
        if (e.evt.metaKey || e.evt.ctrlKey || e.evt.shiftKey) {
          toggleLayerSelection(clickedId);
        } else if (justFinishedCustomDragRef.current) {
          // Click was on top of an active layer; keep current selection
          justFinishedCustomDragRef.current = false;
        } else if (!activeLayerIds.includes(clickedId)) {
          // Clicking a non-active node: only change selection if no active
          // layer is also at this click position (allows click-through)
          const pos = stageRef.current?.getPointerPosition();
          const activeAtPos =
            pos &&
            activeLayerIds.some((id) => {
              const node = stageRef.current?.findOne(`#${id}`);
              if (!node) return false;
              const rect = node.getClientRect({
                relativeTo: stageRef.current!,
              });
              return (
                pos.x >= rect.x &&
                pos.x <= rect.x + rect.width &&
                pos.y >= rect.y &&
                pos.y <= rect.y + rect.height
              );
            });
          if (!activeAtPos) setActiveLayers([clickedId]);
        }
      } else {
        justFinishedCustomDragRef.current = false;
        setActiveLayers([]);
      }
    },
    [
      activeTool,
      activeLayerIds,
      setActiveLayers,
      toggleLayerSelection,
      addTextLayer,
      addShapeLayer,
      updateLayer,
      editingId,
      magicSelection,
    ]
  );

  const handleDragStart = useCallback(
    (e: Konva.KonvaEventObject<DragEvent>) => {
      pushHistory("Move");
      const draggedNode = e.target;
      if (activeLayerIds.includes(draggedNode.id())) {
        const selectedNodes = transformerRef.current?.nodes() || [];
        selectedNodesInitialPos.current = selectedNodes.map((node) => ({
          id: node.id(),
          x: node.x(),
          y: node.y(),
        }));
      }
    },
    [activeLayerIds, pushHistory]
  );

  const handleDragMove = useCallback(
    (e: Konva.KonvaEventObject<DragEvent>) => {
      const node = e.target;
      const { snapDeltaX, snapDeltaY, guides } = calculateSnap(node);

      if (snapDeltaX !== 0) {
        node.x(node.x() + snapDeltaX);
      }
      if (snapDeltaY !== 0) {
        node.y(node.y() + snapDeltaY);
      }

      setSnapGuides(guides);

      if (activeLayerIds.length > 1 && activeLayerIds.includes(node.id())) {
        const initialPos = selectedNodesInitialPos.current.find(
          (p) => p.id === node.id()
        );
        if (initialPos && stageRef.current) {
          const dx = node.x() - initialPos.x;
          const dy = node.y() - initialPos.y;

          selectedNodesInitialPos.current.forEach((p) => {
            if (p.id !== node.id()) {
              const sibling = stageRef.current?.findOne(`#${p.id}`);
              if (sibling) {
                sibling.x(p.x + dx);
                sibling.y(p.y + dy);
              }
            }
          });
        }
      }
    },
    [calculateSnap, activeLayerIds]
  );

  const handleDragEnd = useCallback(
    (e: Konva.KonvaEventObject<DragEvent>, layerId: string) => {
      setSnapGuides({ vertical: [], horizontal: [] });
      const nodes = transformerRef.current?.nodes() || [];
      // Shapes can be dragged before they are selected, so the dragged node
      // is saved even when the transformer holds other nodes (B39)
      const dragged =
        e.target.id() === layerId
          ? e.target
          : (stageRef.current?.findOne(`#${layerId}`) ?? e.target);
      const updates = dragEndPositions(
        { id: layerId, x: dragged.x(), y: dragged.y() },
        nodes.map((node) => ({ id: node.id(), x: node.x(), y: node.y() }))
      );
      useEditorStore.getState().updateLayersMap(updates);
      selectedNodesInitialPos.current = [];
    },
    []
  );

  // Live reflow while a single text layer's transformer handle is dragged.
  // Canva-style: corner handles (aspect locked via keepRatio) scale font + box
  // together; middle-left/right handles change only the wrap width so the text
  // reflows onto new rows. We fold the node's scale into width/fontSize every
  // frame and reset scale to 1 — that's what stops the glyphs from stretching
  // mid-drag. handleTransformEnd then commits the node's current metrics.
  const handleTextTransform = useCallback(
    (e: Konva.KonvaEventObject<Event>) => {
      if (activeLayerIds.length !== 1) {
        return;
      }
      const node = e.target;
      const className = node.getClassName();
      // Plain text renders as a bare Text node; text with a background box
      // renders as a Group(Rect, Text). Handle both so neither stretches.
      const textNode =
        className === "Text"
          ? (node as Konva.Text)
          : ((node as Konva.Group).findOne("Text") as Konva.Text | undefined);
      if (!textNode) {
        return;
      }
      const scaleX = node.scaleX();
      const scaleY = node.scaleY();
      // Middle anchors ignore keepRatio, so a width-only drag keeps scaleY at 1.
      // Any change in scaleY means a corner drag → scale the font too.
      const isCornerDrag = Math.abs(scaleY - 1) > 0.001;
      textNode.width(
        Math.max(
          minTextBoxWidth(textNode.fontSize()),
          textNode.width() * scaleX
        )
      );
      if (isCornerDrag) {
        textNode.fontSize(Math.max(1, textNode.fontSize() * scaleX));
      }
      // Re-fit the background rect to the reflowed text. rect.x() is -padding
      // (see the Group renderer), so padding = -rect.x().
      if (className === "Group") {
        const rectNode = (node as Konva.Group).findOne("Rect") as
          | Konva.Rect
          | undefined;
        if (rectNode) {
          const pad = -rectNode.x();
          rectNode.width(textNode.width() + pad * 2);
          rectNode.height(textNode.height() + pad * 2);
        }
      }
      node.scaleX(1);
      node.scaleY(1);
    },
    [activeLayerIds]
  );

  const handleTransformEnd = useCallback(
    (e: Konva.KonvaEventObject<Event>, layer: EditorLayer) => {
      const node = e.target;

      if (layer.type === "text") {
        // Single text layer: live onTransform already folded scale into the
        // text node's width/fontSize and reset the dragged node's scale to ~1,
        // so commit the text node's current metrics directly. Covers both the
        // bare Text node and the Group(Rect, Text) background variant.
        // (Multi-select falls through to the legacy scale-multiply path below,
        // where scale is still != 1.)
        const className = node.getClassName();
        const isSingleFolded =
          (className === "Text" || className === "Group") &&
          Math.abs(node.scaleX() - 1) < 0.001 &&
          Math.abs(node.scaleY() - 1) < 0.001;
        if (isSingleFolded) {
          const t =
            className === "Text"
              ? (node as Konva.Text)
              : ((node as Konva.Group).findOne("Text") as
                  | Konva.Text
                  | undefined);
          if (t) {
            updateLayer(layer.id, {
              x: node.x(),
              y: node.y(),
              rotation: node.rotation(),
              width: Math.max(
                minTextBoxWidth(t.fontSize()),
                Math.round(t.width())
              ),
              fontSize: Math.max(1, Math.round(t.fontSize())),
            });
            return;
          }
        }
        const scaleX = node.scaleX();
        const scaleY = node.scaleY();
        node.scaleX(1);
        node.scaleY(1);
        const textLayer = layer as TextLayerType;
        const currentWidth = textLayer.width ?? 300;
        const proportional = Math.abs(scaleX - scaleY) < 0.02;
        if (proportional && Math.abs(scaleX - 1) > 0.001) {
          // Corner drag: scale both font size and box width proportionally
          updateLayer(layer.id, {
            x: node.x(),
            y: node.y(),
            rotation: node.rotation(),
            fontSize: Math.max(1, Math.round(textLayer.fontSize * scaleX)),
            width: Math.max(
              minTextBoxWidth(textLayer.fontSize * scaleX),
              Math.round(currentWidth * scaleX)
            ),
          });
        } else if (Math.abs(scaleX - 1) > 0.001) {
          // Horizontal edge drag: resize box width, keep font size
          updateLayer(layer.id, {
            x: node.x(),
            y: node.y(),
            rotation: node.rotation(),
            width: Math.max(
              minTextBoxWidth(textLayer.fontSize),
              Math.round(currentWidth * scaleX)
            ),
          });
        } else {
          // Rotation only or vertical edge (vertical ignored — height is auto)
          updateLayer(layer.id, {
            x: node.x(),
            y: node.y(),
            rotation: node.rotation(),
          });
        }
      } else {
        updateLayer(layer.id, {
          x: node.x(),
          y: node.y(),
          rotation: node.rotation(),
          scaleX: node.scaleX(),
          scaleY: node.scaleY(),
        });
      }
    },
    [updateLayer]
  );

  const onTransformerEnd = () => {
    setSnapGuides({ vertical: [], horizontal: [] });
    const nodes = transformerRef.current?.nodes();
    if (nodes) {
      nodes.forEach((node) => {
        const scaleX = node.scaleX();
        const scaleY = node.scaleY();
        node.scaleX(1);
        node.scaleY(1);

        const layerState = layers.find((l) => l.id === node.id());
        if (layerState?.type === "text") {
          // handleTransformEnd already ran and reset scale to 1 — skip to avoid overwrite
          if (Math.abs(scaleX - 1) < 0.001 && Math.abs(scaleY - 1) < 0.001) {
            // already handled
          } else {
            const currentWidth = (layerState as TextLayerType).width ?? 300;
            const proportional = Math.abs(scaleX - scaleY) < 0.02;
            if (proportional && Math.abs(scaleX - 1) > 0.001) {
              updateLayer(node.id(), {
                x: node.x(),
                y: node.y(),
                rotation: node.rotation(),
                fontSize: Math.max(1, Math.round(layerState.fontSize * scaleX)),
                width: Math.max(
                  minTextBoxWidth(layerState.fontSize * scaleX),
                  Math.round(currentWidth * scaleX)
                ),
              });
            } else if (Math.abs(scaleX - 1) > 0.001) {
              updateLayer(node.id(), {
                x: node.x(),
                y: node.y(),
                rotation: node.rotation(),
                width: Math.max(
                  minTextBoxWidth(layerState.fontSize),
                  Math.round(currentWidth * scaleX)
                ),
              });
            } else {
              updateLayer(node.id(), {
                x: node.x(),
                y: node.y(),
                rotation: node.rotation(),
              });
            }
          }
        } else if (layerState) {
          node.scaleX(scaleX);
          node.scaleY(scaleY);
          updateLayer(node.id(), {
            x: node.x(),
            y: node.y(),
            rotation: node.rotation(),
            scaleX,
            scaleY,
          });
        }
      });
      // History for the transform is pushed once in the Transformer's
      // onTransformStart (before the change), not here after it.
    }
  };

  const hiddenGroupIds = new Set(
    layers.filter((l) => l.type === "group" && !l.visible).map((l) => l.id)
  );

  const renderLayer = (layer: EditorLayer) => {
    if (!layer.visible) return null;
    // Hide children of invisible groups
    if (layer.groupId && hiddenGroupIds.has(layer.groupId)) return null;
    // Group headers render nothing on canvas
    if (layer.type === "group") return null;
    // Hide the layer being actively painted on (preview node takes over)
    if (
      paintPreviewProps?.targetLayerId === layer.id &&
      paintPreviewProps.targetLayerId !== "__new__"
    ) {
      return null;
    }

    const commonProps = {
      layer,
      activeTool,
      isActive: activeLayerIds.includes(layer.id),
      imageCache,
      onDragStart: handleDragStart,
      onDragMove: handleDragMove,
      onDragEnd: handleDragEnd,
      // Konva fires transformstart on every attached node; history is pushed
      // once by the Transformer itself (see onTransformStart on <Transformer>).
      onTransformStart: noopTransformStart,
      onTransform: handleTextTransform,
      onTransformEnd: handleTransformEnd,
      onSelect: (id: string) => {
        setActiveLayers([id]);
      },
      onDblClick: handleTextDblClick,
    };

    switch (layer.type) {
      case "image":
        return renderImageLayer({
          ...commonProps,
          layer: layer as ImageLayerType,
        });
      case "text":
        return renderTextLayer({
          ...commonProps,
          layer: {
            ...(layer as TextLayerType),
            opacity: layer.id === editingId ? 0 : layer.opacity,
          },
        });
      case "shape":
        return renderShapeLayer({
          ...commonProps,
          layer: layer as ShapeLayerType,
        });
      case "animated-image":
        return renderAnimatedImageLayer({
          ...commonProps,
          layer: layer as AnimatedImageLayerType,
        });
      case "draw":
        return renderDrawLayer({
          ...commonProps,
          layer: layer as DrawLayerType,
        });
      case "svg":
        return renderSvgLayer({
          ...commonProps,
          layer: layer as SvgLayerType,
        });
      default:
        return null;
    }
  };

  return (
    <div
      onMouseLeave={() => {
        const div = brushCursorRef.current;
        if (div) div.style.display = "none";
      }}
      onMouseMove={(e) => {
        if (activeTool !== "brush" && activeTool !== "eraser") return;
        const rect = stageContainerRef.current?.getBoundingClientRect();
        if (!rect) return;
        const div = brushCursorRef.current;
        if (div) {
          div.style.left = `${e.clientX - rect.left}px`;
          div.style.top = `${e.clientY - rect.top}px`;
          div.style.display = "block";
        }
      }}
      ref={stageContainerRef}
      style={{
        position: "relative",
        width: workspaceWidth,
        height: workspaceHeight,
        overflow: "visible",
      }}
    >
      <Stage
        height={workspaceHeight}
        onClick={handleStageClick}
        onContextMenu={(e) => {
          e.evt.preventDefault();
          const stage = stageRef.current;
          const pos = stage?.getPointerPosition();
          const container = stageContainerRef.current;
          if (!(container && pos)) return;
          const rect = container.getBoundingClientRect();
          const rawId = resolveClickedLayerId(e.target);
          const clickedId =
            e.target === e.target.getStage() ? null : rawId || null;
          if (clickedId && !activeLayerIds.includes(clickedId)) {
            setActiveLayers([clickedId]);
          }
          const cp6 = toCanvasPos(pos);
          setContextMenu({
            x: e.evt.clientX - rect.left,
            y: e.evt.clientY - rect.top,
            canvasX: cp6.x,
            canvasY: cp6.y,
            layerId: clickedId,
          });
        }}
        onMouseDown={handleStageMouseDown}
        onMouseMove={handleStageMouseMove}
        onMouseUp={handleStageMouseUp}
        onTap={handleStageClick}
        onTouchEnd={handleStageMouseUp}
        onTouchMove={handleStageMouseMove}
        onTouchStart={handleStageMouseDown}
        ref={stageRef}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          background: "transparent",
        }}
        width={workspaceWidth}
      >
        <Layer scaleX={scale} scaleY={scale} x={offsetX} y={offsetY}>
          {/* Covers full workspace area */}
          <Rect
            fill={workspaceBg}
            height={workspaceHeight / scale}
            listening={false}
            width={workspaceWidth / scale}
            x={-offsetX / scale}
            y={-offsetY / scale}
          />
          <Group
            clipFunc={(ctx) => {
              ctx.beginPath();
              ctx.rect(0, 0, width, height);
              ctx.closePath();
            }}
          >
            <Rect
              fill={canvasBg}
              height={height}
              listening={false}
              width={width}
              x={0}
              y={0}
            />

            {showGrid &&
              (() => {
                const step = 50;
                const lines = [];
                for (let x = step; x < width; x += step) {
                  lines.push(
                    <Line
                      key={`grid-v-${x}`}
                      listening={false}
                      points={[x, 0, x, height]}
                      stroke="rgba(255,255,255,0.08)"
                      strokeWidth={screenInv}
                    />
                  );
                }
                for (let y = step; y < height; y += step) {
                  lines.push(
                    <Line
                      key={`grid-h-${y}`}
                      listening={false}
                      points={[0, y, width, y]}
                      stroke="rgba(255,255,255,0.08)"
                      strokeWidth={screenInv}
                    />
                  );
                }
                return lines;
              })()}

            {layers.map(renderLayer)}

            {/* Live paint preview during brush/eraser strokes */}
            {paintPreviewProps && paintCanvas.current && (
              <KonvaImage
                height={paintPreviewProps.height}
                image={paintCanvas.current as unknown as HTMLImageElement}
                listening={false}
                offsetX={paintPreviewProps.flipH ? paintPreviewProps.width : 0}
                offsetY={paintPreviewProps.flipV ? paintPreviewProps.height : 0}
                ref={paintPreviewNodeRef}
                rotation={paintPreviewProps.rotation}
                scaleX={
                  paintPreviewProps.flipH
                    ? -paintPreviewProps.scaleX
                    : paintPreviewProps.scaleX
                }
                scaleY={
                  paintPreviewProps.flipV
                    ? -paintPreviewProps.scaleY
                    : paintPreviewProps.scaleY
                }
                width={paintPreviewProps.width}
                x={paintPreviewProps.x}
                y={paintPreviewProps.y}
              />
            )}
          </Group>

          {/* Individual layer selection outlines (multi-select) */}
          {activeTool === "select" &&
            !editingId &&
            activeLayerIds.length > 1 &&
            activeLayerIds.map((id) => {
              const layer = layers.find((l) => l.id === id);
              if (!layer?.visible) return null;
              return (
                <Rect
                  fill="transparent"
                  height={"height" in layer ? layer.height : 0}
                  key={`sel-outline-${id}`}
                  listening={false}
                  rotation={layer.rotation}
                  scaleX={layer.scaleX}
                  scaleY={layer.scaleY}
                  stroke={UI_COLOR}
                  strokeScaleEnabled={false}
                  // strokeScaleEnabled=false already cancels the Konva stage
                  // scale, so it must NOT be divided by zoom (inv) — that makes
                  // it grow thick when zoomed out. An external CSS zoom is a
                  // separate factor Konva can't see, so still divide by cssZoom.
                  strokeWidth={1.5 / cssZoom}
                  width={"width" in layer ? layer.width : 0}
                  x={layer.x}
                  y={layer.y}
                />
              );
            })}

          {/* User-created guide lines */}
          {userGuides.h.map((y, i) => (
            <Line
              dragBoundFunc={(pos) => ({ x: offsetX, y: pos.y })}
              draggable={activeTool === "select"}
              hitStrokeWidth={8 * screenInv}
              key={`user-guide-h-${i}`}
              listening={activeTool === "select"}
              onDragEnd={(e) => {
                const newY = e.target.y();
                e.target.y(y);
                stageRef.current
                  ?.container()
                  .style.setProperty("cursor", "default");
                if (newY < -20 || newY > height + 20) {
                  removeGuide("h", i);
                } else {
                  moveGuide("h", i, newY);
                }
              }}
              onMouseEnter={() =>
                stageRef.current
                  ?.container()
                  .style.setProperty("cursor", "ns-resize")
              }
              onMouseLeave={() =>
                stageRef.current
                  ?.container()
                  .style.setProperty("cursor", "default")
              }
              points={[0, 0, width, 0]}
              stroke={UI_COLOR}
              strokeWidth={screenInv}
              x={0}
              y={y}
            />
          ))}
          {userGuides.v.map((x, i) => (
            <Line
              dragBoundFunc={(pos) => ({ x: pos.x, y: offsetY })}
              draggable={activeTool === "select"}
              hitStrokeWidth={8 * screenInv}
              key={`user-guide-v-${i}`}
              listening={activeTool === "select"}
              onDragEnd={(e) => {
                const newX = e.target.x();
                e.target.x(x);
                stageRef.current
                  ?.container()
                  .style.setProperty("cursor", "default");
                if (newX < -20 || newX > width + 20) {
                  removeGuide("v", i);
                } else {
                  moveGuide("v", i, newX);
                }
              }}
              onMouseEnter={() =>
                stageRef.current
                  ?.container()
                  .style.setProperty("cursor", "ew-resize")
              }
              onMouseLeave={() =>
                stageRef.current
                  ?.container()
                  .style.setProperty("cursor", "default")
              }
              points={[0, 0, 0, height]}
              stroke={UI_COLOR}
              strokeWidth={screenInv}
              x={x}
              y={0}
            />
          ))}

          {/* Selection Box */}
          {selectionBox && (
            <Rect
              fill="oklch(0.685 0.169 237.323 / 0.15)"
              height={Math.abs(selectionBox.height)}
              listening={false}
              stroke={UI_COLOR}
              strokeWidth={1}
              width={Math.abs(selectionBox.width)}
              x={Math.min(
                selectionBox.startX,
                selectionBox.startX + selectionBox.width
              )}
              y={Math.min(
                selectionBox.startY,
                selectionBox.startY + selectionBox.height
              )}
            />
          )}

          {snapGuides.vertical.map((g) => {
            const tick = 5 * screenInv;
            const w = 1.5 * screenInv;
            return (
              <Group
                key={`snap-v-${g.pos}-${g.start}-${g.end}`}
                listening={false}
              >
                <Line
                  points={[g.pos, g.start, g.pos, g.end]}
                  stroke={SNAP_GUIDE_COLOR}
                  strokeWidth={w}
                />
                <Line
                  points={[g.pos - tick, g.start, g.pos + tick, g.start]}
                  stroke={SNAP_GUIDE_COLOR}
                  strokeWidth={w}
                />
                <Line
                  points={[g.pos - tick, g.end, g.pos + tick, g.end]}
                  stroke={SNAP_GUIDE_COLOR}
                  strokeWidth={w}
                />
              </Group>
            );
          })}
          {snapGuides.horizontal.map((g) => {
            const tick = 5 * screenInv;
            const w = 1.5 * screenInv;
            return (
              <Group
                key={`snap-h-${g.pos}-${g.start}-${g.end}`}
                listening={false}
              >
                <Line
                  points={[g.start, g.pos, g.end, g.pos]}
                  stroke={SNAP_GUIDE_COLOR}
                  strokeWidth={w}
                />
                <Line
                  points={[g.start, g.pos - tick, g.start, g.pos + tick]}
                  stroke={SNAP_GUIDE_COLOR}
                  strokeWidth={w}
                />
                <Line
                  points={[g.end, g.pos - tick, g.end, g.pos + tick]}
                  stroke={SNAP_GUIDE_COLOR}
                  strokeWidth={w}
                />
              </Group>
            );
          })}

          {/* Crop tool overlay */}
          {cropRect && (
            <>
              <Rect
                fill="rgba(0,0,0,0.55)"
                height={10_000 + cropRect.y}
                listening={false}
                ref={overlayTopRef}
                width={20_000}
                x={-10_000}
                y={-10_000}
              />
              <Rect
                fill="rgba(0,0,0,0.55)"
                height={10_000}
                listening={false}
                ref={overlayBottomRef}
                width={20_000}
                x={-10_000}
                y={cropRect.y + cropRect.height}
              />
              <Rect
                fill="rgba(0,0,0,0.55)"
                height={cropRect.height}
                listening={false}
                ref={overlayLeftRef}
                width={10_000 + cropRect.x}
                x={-10_000}
                y={cropRect.y}
              />
              <Rect
                fill="rgba(0,0,0,0.55)"
                height={cropRect.height}
                listening={false}
                ref={overlayRightRef}
                width={10_000}
                x={cropRect.x + cropRect.width}
                y={cropRect.y}
              />
              <Rect
                draggable
                fill="transparent"
                height={cropRect.height}
                onClick={(e) => {
                  e.cancelBubble = true;
                }}
                onDragEnd={() => {
                  const node = cropRectNodeRef.current;
                  if (node)
                    setCropRect((prev) =>
                      prev ? { ...prev, x: node.x(), y: node.y() } : null
                    );
                }}
                onDragMove={updateOverlayFromNode}
                onTap={(e) => {
                  e.cancelBubble = true;
                }}
                ref={cropRectNodeRef}
                stroke={UI_COLOR}
                strokeWidth={1.5 * screenInv}
                width={cropRect.width}
                x={cropRect.x}
                y={cropRect.y}
              />
              <Transformer
                anchorCornerRadius={2}
                anchorFill="#fff"
                anchorSize={10 / cssZoom}
                anchorStroke={UI_COLOR}
                anchorStrokeWidth={1.5 / cssZoom}
                borderStroke={UI_COLOR}
                borderStrokeWidth={1.5 / cssZoom}
                boundBoxFunc={(oldBox, newBox) =>
                  newBox.width < 10 || newBox.height < 10 ? oldBox : newBox
                }
                onTransform={updateOverlayFromNode}
                onTransformEnd={() => {
                  const node = cropRectNodeRef.current;
                  if (!node) return;
                  const newW = node.width() * node.scaleX();
                  const newH = node.height() * node.scaleY();
                  node.width(newW);
                  node.height(newH);
                  node.scaleX(1);
                  node.scaleY(1);
                  setCropRect((prev) =>
                    prev
                      ? {
                          ...prev,
                          x: node.x(),
                          y: node.y(),
                          width: newW,
                          height: newH,
                        }
                      : null
                  );
                }}
                ref={cropTransformerRef}
                rotateEnabled={false}
              />
            </>
          )}

          {/* Corner radius drag handles — position kept in sync imperatively */}
          {activeTool === "select" &&
            activeLayerIds.length === 1 &&
            (() => {
              const handleLayer = layers.find(
                (l) => l.id === activeLayerIds[0]
              );
              if (
                !handleLayer?.visible ||
                (handleLayer.type !== "image" &&
                  handleLayer.type !== "animated-image")
              )
                return null;

              const cr = handleLayer.cornerRadius;
              const isLinked = typeof cr === "number";
              const radii: [number, number, number, number] = isLinked
                ? [cr, cr, cr, cr]
                : cr;
              const maxR = Math.min(handleLayer.width, handleLayer.height) / 2;
              // The handle Group is synced to inherit the layer node's
              // scaleX/scaleY, so geometry inside it is multiplied by the stage
              // zoom (scale), any external CSS zoom (cssZoom), and the layer's
              // own scale. Divide by all three to keep the handles a constant
              // size on screen regardless of any of them.
              const nodeScale =
                Math.sqrt(Math.abs(handleLayer.scaleX * handleLayer.scaleY)) ||
                1;
              const handleRadius = 5 / (scale * cssZoom * nodeScale);
              // Always keep handles MIN_OFFSET local-units inside the corner so
              // they're visible even when cornerRadius === 0.
              const MIN_OFFSET = 14 / (scale * cssZoom * nodeScale);
              const cornerCursors = [
                "nwse-resize",
                "nesw-resize",
                "nwse-resize",
                "nesw-resize",
              ] as const;

              const cx = [
                (r: number) => Math.max(r, MIN_OFFSET),
                (r: number) => handleLayer.width - Math.max(r, MIN_OFFSET),
                (r: number) => handleLayer.width - Math.max(r, MIN_OFFSET),
                (r: number) => Math.max(r, MIN_OFFSET),
              ];
              const cy = [
                (r: number) => Math.max(r, MIN_OFFSET),
                (r: number) => Math.max(r, MIN_OFFSET),
                (r: number) => handleLayer.height - Math.max(r, MIN_OFFSET),
                (r: number) => handleLayer.height - Math.max(r, MIN_OFFSET),
              ];

              return (
                // No position props — synced imperatively via useEffect below
                <Group ref={cornerHandlesGroupRef}>
                  {([0, 1, 2, 3] as const).map((idx) => {
                    const r = Math.min(radii[idx], maxR);
                    return (
                      <Circle
                        draggable
                        fill="#fff"
                        hitStrokeWidth={0}
                        key={idx}
                        onDragMove={(e: Konva.KonvaEventObject<DragEvent>) => {
                          const node = e.target as Konva.Circle;
                          const lx = node.x();
                          const ly = node.y();
                          let newR: number;
                          if (idx === 0)
                            newR = Math.max(0, Math.min(lx, ly, maxR));
                          else if (idx === 1)
                            newR = Math.max(
                              0,
                              Math.min(handleLayer.width - lx, ly, maxR)
                            );
                          else if (idx === 2)
                            newR = Math.max(
                              0,
                              Math.min(
                                handleLayer.width - lx,
                                handleLayer.height - ly,
                                maxR
                              )
                            );
                          else
                            newR = Math.max(
                              0,
                              Math.min(lx, handleLayer.height - ly, maxR)
                            );
                          node.x(cx[idx](newR));
                          node.y(cy[idx](newR));
                          if (isLinked) {
                            updateLayer(handleLayer.id, {
                              cornerRadius: newR,
                            });
                          } else {
                            const next: [number, number, number, number] = [
                              ...radii,
                            ];
                            next[idx] = newR;
                            updateLayer(handleLayer.id, {
                              cornerRadius: next,
                            });
                          }
                        }}
                        onMouseEnter={() => {
                          const container = stageRef.current?.container();
                          if (container)
                            container.style.cursor = cornerCursors[idx];
                        }}
                        onMouseLeave={() => {
                          const container = stageRef.current?.container();
                          if (container) container.style.cursor = "default";
                        }}
                        radius={handleRadius}
                        stroke={UI_COLOR}
                        strokeScaleEnabled={false}
                        strokeWidth={1.5 / cssZoom}
                        x={cx[idx](r)}
                        y={cy[idx](r)}
                      />
                    );
                  })}
                </Group>
              );
            })()}

          <Transformer
            anchorCornerRadius={2}
            anchorFill="#fff"
            anchorSize={10 / cssZoom}
            anchorStroke={UI_COLOR}
            anchorStrokeWidth={1.5 / cssZoom}
            borderEnabled={activeLayerIds.length <= 1}
            borderStroke={UI_COLOR}
            borderStrokeWidth={1.5 / cssZoom}
            boundBoxFunc={snapBoundBoxFunc}
            enabledAnchors={
              activeLayerIds.length > 0 &&
              activeLayerIds.every(
                (id) => layers.find((l) => l.id === id)?.type === "text"
              )
                ? [
                    "top-left",
                    "top-right",
                    "bottom-left",
                    "bottom-right",
                    "middle-left",
                    "middle-right",
                  ]
                : undefined
            }
            onTransform={handleTransformerTransform}
            onTransformEnd={onTransformerEnd}
            onTransformStart={() => pushHistory("Transform")}
            ref={transformerRef}
            rotateAnchorOffset={28}
            rotateEnabled={true}
            rotationSnaps={shiftHeld ? ROTATION_SNAPS_15 : []}
            rotationSnapTolerance={shiftHeld ? 8 : 5}
          />
        </Layer>
      </Stage>

      {editingLayer &&
        editingId &&
        (() => {
          const editingNode = stageRef.current?.findOne(`#${editingId}`);
          // The node's own origin (text box top-left, the rotation pivot),
          // not its axis-aligned client rect, which includes background
          // padding, stroke and shadow and is wrong once rotated (B27)
          const nodeRect = editingNode
            ? editingNode.getAbsolutePosition()
            : null;
          return (
            <textarea
              className="absolute m-0 resize-none border-none bg-transparent p-0 outline-1 focus:outline-blue-500"
              onBlur={handleTextBlur}
              onChange={(e) => {
                updateLayer(editingId, { text: e.target.value });
                e.target.style.height = "0px";
                e.target.style.height = `${e.target.scrollHeight}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  finishTextEdit();
                } else if (e.key === "Enter" && e.shiftKey) {
                  e.preventDefault();
                  finishTextEdit();
                }
              }}
              ref={textAreaRef}
              style={{
                left: nodeRect ? nodeRect.x : offsetX + editingLayer.x * scale,
                top: nodeRect ? nodeRect.y : offsetY + editingLayer.y * scale,
                width: (editingLayer.width ?? 300) * scale,
                height: "auto",
                minHeight:
                  editingLayer.fontSize *
                  (editingLayer.lineHeight ?? 1) *
                  scale,
                overflow: "hidden",
                overflowWrap: "break-word",
                whiteSpace: "pre-wrap",
                fontSize: editingLayer.fontSize * scale,
                fontFamily: editingLayer.fontFamily,
                fontWeight: editingLayer.fontStyle.includes("bold")
                  ? "bold"
                  : "normal",
                fontStyle: editingLayer.fontStyle.includes("italic")
                  ? "italic"
                  : "normal",
                color: editingLayer.fill,
                lineHeight: editingLayer.lineHeight ?? 1,
                letterSpacing: `${(editingLayer.letterSpacing ?? 0) * scale}px`,
                transform: `rotate(${editingLayer.rotation}deg)`,
                transformOrigin: "top left",
                textAlign: editingLayer.align ?? "left",
                textTransform: editingLayer.textTransform ?? "none",
              }}
              value={editingLayer.text}
            />
          );
        })()}

      {/* Pending guide overlays */}
      <div
        ref={pendingGuideHRef}
        style={{
          display: "none",
          position: "absolute",
          left: 0,
          top: 0,
          width: "100%",
          height: "1px",
          background: UI_COLOR,
          opacity: 0.85,
          pointerEvents: "none",
          zIndex: 5,
        }}
      />
      <div
        ref={pendingGuideVRef}
        style={{
          display: "none",
          position: "absolute",
          left: 0,
          top: 0,
          width: "1px",
          height: "100%",
          background: UI_COLOR,
          opacity: 0.85,
          pointerEvents: "none",
          zIndex: 5,
        }}
      />

      {/* Crop hint */}
      {cropRect && (
        <div
          style={{
            position: "absolute",
            bottom: 78,
            left: "50%",
            transform: "translateX(-50%)",
            background: "rgba(0,0,0,0.72)",
            color: "white",
            fontSize: 12,
            padding: "4px 12px",
            borderRadius: 6,
            pointerEvents: "none",
            zIndex: 60,
            whiteSpace: "nowrap",
          }}
        >
          Enter to apply · Esc to cancel
        </div>
      )}

      {/* Brush cursor indicator */}
      <div
        ref={brushCursorRef}
        style={{
          display: "none",
          position: "absolute",
          width: brushSize * scale,
          height: brushSize * scale,
          border: "1.5px solid rgba(255,255,255,0.9)",
          boxShadow: "0 0 0 1px rgba(0,0,0,0.6)",
          borderRadius: "50%",
          transform: "translate(-50%, -50%)",
          pointerEvents: "none",
          zIndex: 20,
        }}
      />

      {/* Marching ants overlay for magic select */}
      <canvas
        height={workspaceHeight}
        ref={overlayCanvasRef}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          pointerEvents: "none",
          zIndex: 15,
        }}
        width={workspaceWidth}
      />

      {/* Magic select hint */}
      {magicSelection && (
        <div
          style={{
            position: "absolute",
            bottom: 78,
            left: "50%",
            transform: "translateX(-50%)",
            background: "rgba(0,0,0,0.72)",
            color: "white",
            fontSize: 12,
            padding: "4px 12px",
            borderRadius: 6,
            pointerEvents: "none",
            zIndex: 60,
            whiteSpace: "nowrap",
          }}
        >
          Delete to erase · Esc to clear
        </div>
      )}

      {contextMenu &&
        (() => {
          const cm = contextMenu;
          const targetLayer = cm.layerId
            ? layers.find((l) => l.id === cm.layerId)
            : null;
          const layerIndex = targetLayer
            ? layers.findIndex((l) => l.id === cm.layerId)
            : -1;
          const isLocked = targetLayer?.locked ?? false;
          const isImage = targetLayer?.type === "image";

          const menuItem = (
            label: string,
            onClick: () => void,
            danger = false
          ) => (
            <button
              className={`flex w-full items-center px-4 py-2 text-left text-sm ${danger ? "text-red-400 hover:bg-red-900/30" : "text-neutral-100 hover:bg-neutral-700"}`}
              key={label}
              onClick={() => {
                setContextMenu(null);
                onClick();
              }}
              type="button"
            >
              {label}
            </button>
          );

          const divider = (key: string) => (
            <div className="my-1 border-neutral-700 border-t" key={key} />
          );

          return (
            <div
              className="absolute z-50 min-w-[200px] overflow-hidden rounded-lg border border-neutral-600 bg-neutral-800 py-1 shadow-xl"
              onClick={(e) => e.stopPropagation()}
              style={{
                left: cm.x,
                top: cm.y,
                transformOrigin: "top left",
              }}
            >
              {targetLayer ? (
                <>
                  {menuItem("Copy", () => copyLayers())}
                  {menuItem("Duplicate", () => duplicateLayer(cm.layerId!))}
                  {divider("d1")}
                  {menuItem("Bring to Front", () =>
                    reorderLayers(layerIndex, layers.length - 1)
                  )}
                  {menuItem("Move Forward", () => moveLayer(cm.layerId!, "up"))}
                  {menuItem("Move Backward", () =>
                    moveLayer(cm.layerId!, "down")
                  )}
                  {menuItem("Send to Back", () => reorderLayers(layerIndex, 0))}
                  {divider("d2")}
                  {isImage &&
                    menuItem("Set as Background", () =>
                      setLayerAsBackground(cm.layerId!)
                    )}
                  {isImage &&
                    menuItem("Remove Background", () =>
                      handleRemoveBackground(cm.layerId!)
                    )}
                  {isImage && divider("d3")}
                  {menuItem("Reset Transform", () => {
                    pushHistory("Reset Transform");
                    updateLayer(cm.layerId!, {
                      x: 0,
                      y: 0,
                      rotation: 0,
                      scaleX: 1,
                      scaleY: 1,
                    });
                  })}
                  {/* True visual box: right for text height, rotation and
                      centred shapes (B28, B30) */}
                  {menuItem("Center on Canvas", () =>
                    alignLayers([cm.layerId!], ["center", "middle"])
                  )}
                  {menuItem("Fit to Canvas", () => {
                    const l = layers.find((lay) => lay.id === cm.layerId!);
                    if (!l) return;
                    const { w: lw, h: lh } = getLayerDimensions(l);
                    pushHistory("Fit to Canvas");
                    const s =
                      lw > 0 && lh > 0 ? Math.min(width / lw, height / lh) : 1;
                    updateLayer(cm.layerId!, {
                      scaleX: s,
                      scaleY: s,
                      rotation: 0,
                      x: (width - lw * s) / 2,
                      y: (height - lh * s) / 2,
                    });
                  })}
                  {menuItem("Stretch to Canvas", () => {
                    const l = layers.find((lay) => lay.id === cm.layerId!);
                    if (!l) return;
                    const { w: lw, h: lh } = getLayerDimensions(l);
                    pushHistory("Stretch to Canvas");
                    updateLayer(cm.layerId!, {
                      scaleX: lw > 0 ? width / lw : 1,
                      scaleY: lh > 0 ? height / lh : 1,
                      rotation: 0,
                      x: 0,
                      y: 0,
                    });
                  })}
                  {divider("d-transform")}
                  {menuItem(isLocked ? "Unlock Layer" : "Lock Layer", () =>
                    updateLayer(cm.layerId!, { locked: !isLocked })
                  )}
                  {divider("d4")}
                  {menuItem("Paste", () =>
                    handleSmartPaste(cm.canvasX, cm.canvasY)
                  )}
                  {menuItem("Delete", () => removeLayer(cm.layerId!), true)}
                </>
              ) : (
                menuItem("Paste", () =>
                  handleSmartPaste(cm.canvasX, cm.canvasY)
                )
              )}
            </div>
          );
        })()}
    </div>
  );
}
