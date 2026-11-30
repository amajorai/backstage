import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@repo/ui/tooltip";
import { Plus } from "lucide-react";
import { useMemo, useRef } from "react";
import {
  ARTBOARD_LABEL_HEIGHT,
  ARTBOARD_TOP,
  artboardLeft,
  boardSize,
} from "@/components/editor/page-views/artboard-layout";
import { PageActions } from "@/components/editor/page-views/page-actions";
import { PageCanvas } from "@/components/editor/page-views/page-canvas";
import type {
  ActiveCanvasProps,
  PageListProps,
} from "@/components/editor/page-views/types";
import { useArtboardPanZoom } from "@/components/editor/page-views/use-artboard-pan-zoom";
import { useElementSize } from "@/hooks/use-element-size";
import * as sounds from "@/lib/sounds";

const ACCENT = "oklch(0.685 0.169 237.323)";

type ArtboardViewProps = PageListProps & ActiveCanvasProps;

/** Every page side by side on a board that pans and zooms like a design tool. */
export function ArtboardView({
  pages,
  activePageIndex,
  canvasWidth,
  canvasHeight,
  setActivePage,
  addPage,
  duplicatePage,
  removePage,
  ...canvasProps
}: ArtboardViewProps) {
  const { isDark } = canvasProps;
  const containerRef = useRef<HTMLDivElement>(null);
  const view = useElementSize(containerRef, { width: 800, height: 600 });
  const board = useMemo(
    () => boardSize(pages.length, canvasWidth, canvasHeight),
    [pages.length, canvasWidth, canvasHeight]
  );
  const { zoom, panOffset, cursor, onMouseDown, onMouseMove, onMouseUp } =
    useArtboardPanZoom(containerRef, view, board);

  return (
    <TooltipProvider>
      <div
        className="relative h-full w-full select-none overflow-hidden"
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        ref={containerRef}
        style={{
          background: isDark ? "#111111" : "#d4d4d4",
          cursor,
        }}
      >
        <div
          style={{
            position: "absolute",
            top: panOffset.y,
            left: panOffset.x,
            transform: `scale(${zoom})`,
            transformOrigin: "0 0",
            width: board.width,
            height: board.height,
          }}
        >
          {pages.map((page, index) => {
            const isActive = index === activePageIndex;
            const activate = () => {
              sounds.click();
              setActivePage(index);
            };
            let labelColor = isDark ? "#737373" : "#525252";
            if (isActive) {
              labelColor = ACCENT;
            }

            return (
              <div
                key={page.id}
                style={{
                  position: "absolute",
                  left: artboardLeft(index, canvasWidth),
                  top: ARTBOARD_TOP,
                }}
              >
                {/* Artboard label + controls */}
                <div
                  style={{
                    position: "absolute",
                    top: -ARTBOARD_LABEL_HEIGHT,
                    left: 0,
                    width: canvasWidth,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    userSelect: "none",
                  }}
                >
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: isActive ? 600 : 400,
                      color: labelColor,
                      whiteSpace: "nowrap",
                    }}
                  >
                    Page {index + 1}
                  </span>
                  <PageActions
                    className="flex gap-0.5"
                    duplicatePage={duplicatePage}
                    index={index}
                    pageCount={pages.length}
                    removePage={removePage}
                    stopPropagation
                    style={{ pointerEvents: "auto" }}
                  />
                </div>

                {/* Artboard content */}
                <div
                  onClick={isActive ? undefined : activate}
                  style={{
                    width: canvasWidth,
                    height: canvasHeight,
                    overflow: "hidden",
                    cursor: isActive ? "default" : "pointer",
                    boxShadow: isActive
                      ? `0 0 0 2px ${ACCENT}, 0 8px 32px rgba(0,0,0,0.6)`
                      : "0 4px 20px rgba(0,0,0,0.5)",
                  }}
                >
                  <PageCanvas
                    {...canvasProps}
                    canvasHeight={canvasHeight}
                    canvasWidth={canvasWidth}
                    cssZoom={zoom}
                    isActive={isActive}
                    onActivate={activate}
                    page={page}
                    scale={1}
                    workspaceHeight={canvasHeight}
                    workspaceWidth={canvasWidth}
                  />
                </div>
              </div>
            );
          })}

          {/* Add page artboard */}
          <div
            style={{
              position: "absolute",
              left: artboardLeft(pages.length, canvasWidth),
              top: ARTBOARD_TOP,
            }}
          >
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => {
                    sounds.click();
                    addPage();
                  }}
                  style={{
                    width: Math.max(120, canvasWidth * 0.3),
                    height: canvasHeight,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    background: isDark
                      ? "rgba(255,255,255,0.04)"
                      : "rgba(0,0,0,0.06)",
                    border: `2px dashed ${isDark ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.2)"}`,
                    borderRadius: 4,
                    cursor: "pointer",
                    color: "#737373",
                  }}
                  type="button"
                >
                  <Plus
                    style={{
                      width: 24,
                      height: 24,
                      color: isDark ? "#525252" : "#737373",
                    }}
                  />
                  <span
                    style={{
                      fontSize: 12,
                      color: isDark ? "#525252" : "#737373",
                    }}
                  >
                    Add page
                  </span>
                </button>
              </TooltipTrigger>
              <TooltipContent>Add new page</TooltipContent>
            </Tooltip>
          </div>
        </div>

        {/* Zoom level indicator */}
        <div className="pointer-events-none absolute right-3 bottom-3 rounded bg-black/50 px-2 py-0.5 font-mono text-neutral-300 text-xs">
          {Math.round(zoom * 100)}%
        </div>
      </div>
    </TooltipProvider>
  );
}
