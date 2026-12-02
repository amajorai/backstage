import { KonvaCanvas } from "@/components/editor/KonvaCanvas";
import { StaticPageCanvas } from "@/components/editor/StaticPageCanvas";
import type { Page } from "@/stores/use-editor-store";
import type { ActiveCanvasProps } from "./types";

interface PageCanvasProps extends ActiveCanvasProps {
  page: Page;
  isActive: boolean;
  canvasWidth: number;
  canvasHeight: number;
  scale: number;
  workspaceWidth: number;
  workspaceHeight: number;
  /** CSS zoom applied around the canvas (artboard view). */
  cssZoom?: number;
  /** Click on an inactive page. */
  onActivate: () => void;
}

/** The live editor canvas for the active page, a static render for the rest. */
export function PageCanvas({
  page,
  isActive,
  canvasWidth,
  canvasHeight,
  scale,
  workspaceWidth,
  workspaceHeight,
  cssZoom,
  onActivate,
  exportRef,
  startPendingGuideRef,
  showGrid,
  isDark,
}: PageCanvasProps) {
  if (isActive) {
    return (
      <KonvaCanvas
        cssZoom={cssZoom}
        height={canvasHeight}
        isDark={isDark}
        onExportRef={exportRef}
        panOffset={{ x: 0, y: 0 }}
        scale={scale}
        showGrid={showGrid}
        startPendingGuideRef={startPendingGuideRef}
        width={canvasWidth}
        workspaceHeight={workspaceHeight}
        workspaceWidth={workspaceWidth}
      />
    );
  }
  return (
    <StaticPageCanvas
      canvasHeight={canvasHeight}
      canvasWidth={canvasWidth}
      layers={page.layers}
      onClick={onActivate}
      scale={scale}
    />
  );
}
