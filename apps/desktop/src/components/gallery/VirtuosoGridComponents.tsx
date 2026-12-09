import { type CSSProperties, forwardRef, type HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/**
 * Stable grid list component for VirtuosoGrid.
 * MUST be defined outside the parent component to prevent remounting.
 */
export const GridList = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement>
>(({ children, style, className, ...props }, ref) => (
  <div
    ref={ref}
    style={style}
    {...props}
    className={cn("grid gap-4 px-4 pt-4 pb-4", className)}
  >
    {children}
  </div>
));
GridList.displayName = "GridList";

/**
 * Stable grid item component for VirtuosoGrid.
 * MUST be defined outside the parent component to prevent remounting.
 * Its place in the grid orders the cards' first appear (motion.css), which
 * plays only while the grid's wrapper has `data-cards-intro`.
 */
export const GridItem = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & { "data-index"?: number }
>(({ children, className, style, ...props }, ref) => (
  <div
    ref={ref}
    {...props}
    className={cn("bs-card-in", className)}
    style={
      { ...style, "--bs-card-i": props["data-index"] ?? 0 } as CSSProperties
    }
  >
    {children}
  </div>
));
GridItem.displayName = "GridItem";

export function GridFooter() {
  // Room for the floating toolbar islands over the bottom of the grid.
  return <div className="col-span-full h-20" />;
}

export function GridHeader() {
  // The spacer is the room for the floating header; it is only as tall as the
  // header in a pane that scrolls under it (see islands.css).
  return (
    <>
      <div className="bs-header-spacer" />
      <div className="col-span-full h-4" />
    </>
  );
}

export const gridComponents = {
  List: GridList,
  Item: GridItem,
  Footer: GridFooter,
  Header: GridHeader,
};
