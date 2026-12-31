// How the image is shown: one page or several, the zoom, and moving it around
// with the middle mouse button or with Space held.
import { useEffect, useRef, useState } from "react";
import type { EditorViewMode } from "@/components/editor/editor-view-menu";
import { isBusyElsewhere } from "@/components/editor/image-editor/use-editor-shortcuts";
import type { Size } from "@/lib/export-options";
import { isEditorTabFocused } from "@/stores/use-tabs-store";

export type CanvasView = ReturnType<typeof useCanvasView>;

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 5;
/** Free space around an image that fits the window. */
const FIT_PADDING = 60;

const clampZoom = (zoom: number): number =>
  Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));

/** Whether a view shows one canvas that can be zoomed and moved. */
const isMovable = (mode: EditorViewMode): boolean =>
  mode === "single" || mode === "horizontal";

export function useCanvasView(tabId: string, canvasSize: Size) {
  const containerRef = useRef<HTMLDivElement>(null);
  /** Covers the canvas while Space is held. */
  const panLayerRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<EditorViewMode>("single");
  const [zoom, setZoom] = useState(1);
  const [workspaceSize, setWorkspaceSize] = useState<Size>({
    width: 800,
    height: 600,
  });
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const panOffsetRef = useRef(panOffset);
  panOffsetRef.current = panOffset;
  const [isPanMode, setIsPanMode] = useState(false);
  const [isPanning, setIsPanning] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      // 0 while the editor is hidden behind another tab
      if (width > 0 && height > 0) {
        setWorkspaceSize({ width, height });
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const canMove = isMovable(mode);

  // Ctrl + wheel zooms
  useEffect(() => {
    const container = containerRef.current;
    if (!(container && canMove)) {
      return;
    }
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY > 0 ? -0.1 : 0.1;
        setZoom((prev) => clampZoom(prev + delta));
      }
    };
    container.addEventListener("wheel", onWheel, { passive: false });
    return () => container.removeEventListener("wheel", onWheel);
  }, [canMove]);

  // Hold Space to move the image
  useEffect(() => {
    // Space presses a button reached with Tab. A button that was clicked keeps
    // the focus too, but there Space goes on moving the image.
    let isTabbing = false;
    const onPointerDown = () => {
      isTabbing = false;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Tab") {
        isTabbing = true;
      }
      // Editor hidden behind another tab: leave Space to that page (B11)
      if (e.code !== "Space" || !isEditorTabFocused(tabId)) {
        return;
      }
      const isOnControl = isTabbing && document.activeElement !== document.body;
      if (!(isOnControl || isBusyElsewhere())) {
        e.preventDefault();
        setIsPanMode(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        setIsPanMode(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown, { capture: true });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, {
        capture: true,
      });
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [tabId]);

  // Drag with the middle button, or with the left one on the pan layer
  useEffect(() => {
    const container = containerRef.current;
    if (!(container && canMove)) {
      return;
    }
    let drag: { button: number; x: number; y: number } | null = null;
    const stop = () => {
      drag = null;
      setIsPanning(false);
    };
    const onDown = (e: MouseEvent) => {
      const isOnPanLayer = e.button === 0 && e.target === panLayerRef.current;
      if (e.button !== 1 && !isOnPanLayer) {
        return;
      }
      e.stopPropagation();
      e.preventDefault();
      drag = {
        button: e.button,
        x: panOffsetRef.current.x - e.clientX,
        y: panOffsetRef.current.y - e.clientY,
      };
      setIsPanning(true);
    };
    const onMove = (e: MouseEvent) => {
      // The pan layer goes away when Space is released, and the drag with it
      if (drag?.button === 0 && !panLayerRef.current) {
        stop();
      } else if (drag) {
        setPanOffset({ x: drag.x + e.clientX, y: drag.y + e.clientY });
      }
    };
    const onUp = (e: MouseEvent) => {
      if (drag?.button === e.button) {
        stop();
      }
    };
    container.addEventListener("mousedown", onDown, { capture: true });
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      container.removeEventListener("mousedown", onDown, { capture: true });
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [canMove]);

  useEffect(() => {
    if (!isPanning) {
      return;
    }
    document.body.style.cursor = "grabbing";
    return () => {
      document.body.style.cursor = "";
    };
  }, [isPanning]);

  const fitScale = Math.min(
    (workspaceSize.width - FIT_PADDING * 2) / canvasSize.width,
    (workspaceSize.height - FIT_PADDING * 2) / canvasSize.height,
    1
  );

  return {
    containerRef,
    isPanMode,
    isPanning,
    mode,
    panLayerRef,
    panOffset,
    /** Screen pixels for each pixel of the image. */
    scale: fitScale * zoom,
    setMode,
    workspaceSize,
    zoom,
    zoomFit: () => setZoom(1),
    zoomIn: () => setZoom((prev) => clampZoom(prev + 0.25)),
    zoomOut: () => setZoom((prev) => clampZoom(prev - 0.25)),
  };
}
