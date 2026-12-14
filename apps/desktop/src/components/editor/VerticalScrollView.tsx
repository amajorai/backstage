import { Button } from "@repo/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@repo/ui/tooltip";
import { Plus } from "lucide-react";
import { useRef } from "react";
import { PageActions } from "@/components/editor/page-views/page-actions";
import { PageCanvas } from "@/components/editor/page-views/page-canvas";
import type {
  ActiveCanvasProps,
  PageListProps,
} from "@/components/editor/page-views/types";
import { useElementSize } from "@/hooks/use-element-size";
import * as sounds from "@/lib/sounds";

type VerticalScrollViewProps = PageListProps & ActiveCanvasProps;

const PADDING = 48;
const GAP = 40;

/** Pages stacked in a scrolling column, fitted to the view width. */
export function VerticalScrollView({
  pages,
  activePageIndex,
  canvasWidth,
  canvasHeight,
  setActivePage,
  addPage,
  duplicatePage,
  removePage,
  ...canvasProps
}: VerticalScrollViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { width: containerWidth } = useElementSize(containerRef, {
    width: 800,
    height: 0,
  });

  const scale = Math.min((containerWidth - PADDING * 2) / canvasWidth, 1);
  const pageDisplayWidth = canvasWidth * scale;
  const pageDisplayHeight = canvasHeight * scale;

  return (
    <div
      className="h-full w-full overflow-y-auto"
      ref={containerRef}
      style={{ background: "#171717" }}
    >
      <div
        className="flex flex-col items-center"
        style={{ paddingTop: PADDING, paddingBottom: PADDING, gap: GAP }}
      >
        <TooltipProvider>
          {pages.map((page, index) => {
            const isActive = index === activePageIndex;
            const activate = () => {
              sounds.click();
              setActivePage(index);
            };
            return (
              <div className="group flex flex-col items-center" key={page.id}>
                <div className="mb-2 text-center font-medium text-neutral-400 text-xs">
                  Page {index + 1}
                </div>
                <div
                  className="relative"
                  onClick={isActive ? undefined : activate}
                  style={{
                    width: pageDisplayWidth,
                    height: pageDisplayHeight,
                    boxShadow: "0 4px 24px rgba(0,0,0,0.5)",
                    outline: isActive
                      ? "2px solid oklch(0.685 0.169 237.323)"
                      : "none",
                    outlineOffset: 2,
                    overflow: "hidden",
                    cursor: isActive ? "default" : "pointer",
                  }}
                >
                  <PageCanvas
                    {...canvasProps}
                    canvasHeight={canvasHeight}
                    canvasWidth={canvasWidth}
                    isActive={isActive}
                    onActivate={activate}
                    page={page}
                    scale={scale}
                    workspaceHeight={pageDisplayHeight}
                    workspaceWidth={pageDisplayWidth}
                  />
                  <PageActions
                    className="absolute right-0 bottom-0 left-0 flex justify-center gap-0.5 p-1 opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:opacity-100"
                    duplicatePage={duplicatePage}
                    index={index}
                    pageCount={pages.length}
                    removePage={removePage}
                    stopPropagation
                  />
                </div>
              </div>
            );
          })}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                className="mt-2"
                onClick={() => {
                  sounds.click();
                  addPage();
                }}
                size="sm"
                style={{ width: pageDisplayWidth }}
                variant="outline"
              >
                <Plus className="mr-1.5 size-4" />
                Add page
              </Button>
            </TooltipTrigger>
            <TooltipContent>Add new page</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
    </div>
  );
}
