import { Button } from "@repo/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@repo/ui/tooltip";
import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { PageActions } from "@/components/editor/page-views/page-actions";
import type { PageListProps } from "@/components/editor/page-views/types";
import { StaticPageCanvas } from "@/components/editor/StaticPageCanvas";
import * as sounds from "@/lib/sounds";

const STRIP_HEIGHT = 128;

interface HorizontalSlideViewProps extends PageListProps {
  children: ReactNode;
}

/** The active page (children) above a strip of page thumbnails. */
export function HorizontalSlideView({
  pages,
  activePageIndex,
  canvasWidth,
  canvasHeight,
  setActivePage,
  addPage,
  duplicatePage,
  removePage,
  children,
}: HorizontalSlideViewProps) {
  const thumbScale = Math.min((STRIP_HEIGHT - 36) / canvasHeight, 0.15);
  const thumbW = Math.round(canvasWidth * thumbScale);
  const thumbH = Math.round(canvasHeight * thumbScale);

  return (
    <div className="flex h-full w-full flex-col">
      <div className="relative flex flex-1 items-center justify-center overflow-hidden">
        {children}
      </div>

      <div
        style={{
          height: STRIP_HEIGHT,
          background: "#0d0d0d",
          borderTop: "1px solid rgba(255,255,255,0.07)",
          flexShrink: 0,
        }}
      >
        <div
          className="flex h-full items-center gap-3 overflow-x-auto px-4"
          style={{ scrollbarWidth: "thin" }}
        >
          <TooltipProvider>
            {pages.map((page, index) => {
              const isActive = index === activePageIndex;
              return (
                <div className="group relative flex-shrink-0" key={page.id}>
                  <div
                    className="mb-1.5 text-center text-neutral-500"
                    style={{ fontSize: 10 }}
                  >
                    {index + 1}
                  </div>
                  <div
                    onClick={() => {
                      sounds.click();
                      setActivePage(index);
                    }}
                    style={{
                      width: thumbW,
                      height: thumbH,
                      outline: isActive
                        ? "2px solid oklch(0.685 0.169 237.323)"
                        : "1px solid rgba(255,255,255,0.12)",
                      outlineOffset: isActive ? 1 : 0,
                      cursor: "pointer",
                      overflow: "hidden",
                      boxShadow: "0 2px 8px rgba(0,0,0,0.5)",
                    }}
                  >
                    <StaticPageCanvas
                      canvasHeight={canvasHeight}
                      canvasWidth={canvasWidth}
                      layers={page.layers}
                      scale={thumbScale}
                    />
                  </div>

                  <PageActions
                    className="absolute right-0 bottom-0 left-0 flex justify-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:opacity-100"
                    duplicatePage={duplicatePage}
                    index={index}
                    pageCount={pages.length}
                    removePage={removePage}
                  />
                </div>
              );
            })}

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  className="flex-shrink-0"
                  onClick={() => {
                    sounds.click();
                    addPage();
                  }}
                  size="icon"
                  style={{ width: Math.max(28, thumbW * 0.5), height: thumbH }}
                  variant="outline"
                >
                  <Plus className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Add page</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      </div>
    </div>
  );
}
