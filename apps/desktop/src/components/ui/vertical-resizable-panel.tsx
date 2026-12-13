import { type ReactNode, useCallback, useRef, useState } from "react";
import { cn } from "@/lib/utils";

interface VerticalResizablePanelProps {
  topPanel: ReactNode;
  bottomPanel: ReactNode;
  defaultTopHeight?: number; // percentage 0-100
  minTopHeight?: number; // percentage
  maxTopHeight?: number; // percentage
  className?: string;
  /** Float each pane as its own island, with the resize handle in the gap. */
  islands?: boolean;
}

export function VerticalResizablePanel({
  topPanel,
  bottomPanel,
  defaultTopHeight = 40,
  minTopHeight = 20,
  maxTopHeight = 80,
  className,
  islands = false,
}: VerticalResizablePanelProps) {
  const [topHeight, setTopHeight] = useState(defaultTopHeight);
  const containerRef = useRef<HTMLDivElement>(null);
  const isResizing = useRef(false);
  const startY = useRef(0);
  const startHeight = useRef(0);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      isResizing.current = true;
      startY.current = e.clientY;
      startHeight.current = topHeight;

      const handleMouseMove = (e: MouseEvent) => {
        if (!(isResizing.current && containerRef.current)) {
          return;
        }
        const containerHeight = containerRef.current.clientHeight;
        const deltaY = e.clientY - startY.current;
        const deltaPercent = (deltaY / containerHeight) * 100;
        const newHeight = Math.max(
          minTopHeight,
          Math.min(maxTopHeight, startHeight.current + deltaPercent)
        );
        setTopHeight(newHeight);
      };

      const handleMouseUp = () => {
        isResizing.current = false;
        document.removeEventListener("mousemove", handleMouseMove);
        document.removeEventListener("mouseup", handleMouseUp);
      };

      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
    },
    [topHeight, minTopHeight, maxTopHeight]
  );

  return (
    <div
      className={cn(
        "relative flex h-full w-full flex-col",
        islands && "gap-2",
        className
      )}
      ref={containerRef}
    >
      {/* Top panel */}
      <div
        className={cn(
          "shrink-0 overflow-hidden",
          islands && "bs-island bs-island-panel"
        )}
        style={{ height: `${topHeight}%` }}
      >
        {topPanel}
      </div>
      {/* Bottom panel */}
      <div
        className={cn(
          "min-h-0 flex-1 overflow-hidden",
          islands && "bs-island bs-island-panel"
        )}
      >
        {bottomPanel}
      </div>
      {/* Resize handle: on the boundary, or filling the gap between islands */}
      <div
        className="absolute z-10 h-2 w-full cursor-row-resize"
        onMouseDown={handleMouseDown}
        style={{
          top: islands ? `${topHeight}%` : `calc(${topHeight}% - 4px)`,
        }}
      />
    </div>
  );
}
