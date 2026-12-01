import {
  type MouseEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ElementSize } from "@/hooks/use-element-size";
import { useEditorTabId } from "@/stores/editor-store-context";
import { isEditorTabFocused } from "@/stores/use-tabs-store";
import { fitBoard, type Point, panForZoom, wheelZoom } from "./artboard-layout";

interface PanStart {
  mouseX: number;
  mouseY: number;
  offsetX: number;
  offsetY: number;
}

/**
 * Zoom and pan for the artboard board: fitted once when the view is first
 * measured, ctrl or cmd + wheel zooms around the pointer, and a middle-button
 * drag or space + drag pans.
 */
export function useArtboardPanZoom(
  containerRef: RefObject<HTMLDivElement | null>,
  view: ElementSize,
  board: ElementSize
) {
  const [zoom, setZoom] = useState(1);
  const [panOffset, setPanOffset] = useState<Point>({ x: 0, y: 0 });
  const [isSpaceDown, setIsSpaceDown] = useState(false);
  const isPanningRef = useRef(false);
  const panStartRef = useRef<PanStart | null>(null);
  const initializedRef = useRef(false);
  const editorTabId = useEditorTabId();

  useEffect(() => {
    if (initializedRef.current || !view.width || !view.height) {
      return;
    }
    initializedRef.current = true;
    const fitted = fitBoard(view, board);
    setZoom(fitted.zoom);
    setPanOffset(fitted.pan);
  }, [view, board]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !isEditorTabFocused(editorTabId)) {
        return;
      }
      const tag = (document.activeElement as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") {
        return;
      }
      e.preventDefault();
      setIsSpaceDown(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== "Space") {
        return;
      }
      setIsSpaceDown(false);
      isPanningRef.current = false;
      panStartRef.current = null;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [editorTabId]);

  const handleWheel = useCallback(
    (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) {
        return;
      }
      e.preventDefault();
      const container = containerRef.current;
      if (!container) {
        return;
      }
      const rect = container.getBoundingClientRect();
      const pointer = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      setZoom((prev) => {
        const next = wheelZoom(prev, e.deltaY);
        setPanOffset((pan) => panForZoom(pan, pointer, prev, next));
        return next;
      });
    },
    [containerRef]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [containerRef, handleWheel]);

  const onMouseDown = useCallback(
    (e: MouseEvent) => {
      if (e.button === 1 || (e.button === 0 && isSpaceDown)) {
        isPanningRef.current = true;
        panStartRef.current = {
          mouseX: e.clientX,
          mouseY: e.clientY,
          offsetX: panOffset.x,
          offsetY: panOffset.y,
        };
        e.preventDefault();
      }
    },
    [isSpaceDown, panOffset]
  );

  const onMouseMove = useCallback((e: MouseEvent) => {
    const start = panStartRef.current;
    if (!(isPanningRef.current && start)) {
      return;
    }
    setPanOffset({
      x: start.offsetX + (e.clientX - start.mouseX),
      y: start.offsetY + (e.clientY - start.mouseY),
    });
  }, []);

  const onMouseUp = useCallback(() => {
    isPanningRef.current = false;
    panStartRef.current = null;
  }, []);

  let cursor = "default";
  if (isSpaceDown) {
    cursor = isPanningRef.current ? "grabbing" : "grab";
  }

  return { zoom, panOffset, cursor, onMouseDown, onMouseMove, onMouseUp };
}
