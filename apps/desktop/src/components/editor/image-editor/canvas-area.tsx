// The middle of the image editor: the open page, or all pages in a view.
import { type MutableRefObject, useRef } from "react";
import { ArtboardView } from "@/components/editor/ArtboardView";
import { HorizontalSlideView } from "@/components/editor/HorizontalSlideView";
import { CanvasRulers } from "@/components/editor/image-editor/canvas-rulers";
import type { CanvasView } from "@/components/editor/image-editor/use-canvas-view";
import { KonvaCanvas } from "@/components/editor/KonvaCanvas";
import { PageCarousel } from "@/components/editor/PageCarousel";
import { VerticalScrollView } from "@/components/editor/VerticalScrollView";
import { useIsDark } from "@/hooks/use-is-dark";
import type { Size } from "@/lib/export-options";
import { useEditorStore } from "@/stores/editor-store-context";

interface CanvasAreaProps {
  canvasSize: Size;
  exportRef: MutableRefObject<(() => string) | null>;
  view: CanvasView;
}

export function CanvasArea({ canvasSize, exportRef, view }: CanvasAreaProps) {
  const isDark = useIsDark();
  const showGrid = useEditorStore((s) => s.showGrid);
  const showRulers = useEditorStore((s) => s.showRulers);
  const pageList = {
    activePageIndex: useEditorStore((s) => s.activePageIndex),
    addPage: useEditorStore((s) => s.addPage),
    canvasHeight: canvasSize.height,
    canvasWidth: canvasSize.width,
    duplicatePage: useEditorStore((s) => s.duplicatePage),
    pages: useEditorStore((s) => s.pages),
    removePage: useEditorStore((s) => s.removePage),
    setActivePage: useEditorStore((s) => s.setActivePage),
  };
  const startPendingGuideRef = useRef<((type: "h" | "v") => void) | null>(null);
  const activeCanvas = { exportRef, isDark, showGrid, startPendingGuideRef };

  const canvas = (
    <>
      <KonvaCanvas
        height={canvasSize.height}
        isDark={isDark}
        onExportRef={exportRef}
        panOffset={view.panOffset}
        scale={view.scale}
        showGrid={showGrid}
        startPendingGuideRef={startPendingGuideRef}
        width={canvasSize.width}
        workspaceHeight={view.workspaceSize.height}
        workspaceWidth={view.workspaceSize.width}
      />
      {view.isPanMode && (
        <div
          className="absolute inset-0 z-[100]"
          ref={view.panLayerRef}
          style={{ cursor: view.isPanning ? "grabbing" : "grab" }}
        />
      )}
    </>
  );

  return (
    <div
      className="relative flex flex-1 overflow-hidden rounded-[1.15rem]"
      ref={view.containerRef}
    >
      {view.mode === "single" && (
        <div className="@container/canvas relative flex h-full w-full items-center justify-center bg-neutral-900">
          {showRulers && (
            <CanvasRulers
              canvasSize={canvasSize}
              isDark={isDark}
              startPendingGuideRef={startPendingGuideRef}
              view={view}
            />
          )}
          {canvas}
          <div className="absolute bottom-4 left-1/2 z-50 -translate-x-1/2">
            <PageCarousel />
          </div>
        </div>
      )}
      {view.mode === "vertical" && (
        <VerticalScrollView {...pageList} {...activeCanvas} />
      )}
      {view.mode === "horizontal" && (
        <HorizontalSlideView {...pageList}>
          <div className="relative flex h-full w-full items-center justify-center bg-neutral-900">
            {canvas}
          </div>
        </HorizontalSlideView>
      )}
      {view.mode === "artboard" && (
        <ArtboardView {...pageList} {...activeCanvas} />
      )}
    </div>
  );
}
