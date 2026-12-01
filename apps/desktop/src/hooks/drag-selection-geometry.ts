// Pure geometry of the drag box that `use-drag-selection.ts` draws, which is
// the box between the press and the pointer, and whether a tile touches it.
// All values are in the scroll container's content coordinates.

export interface Point {
  x: number;
  y: number;
}

export interface SelectionBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A point on screen in the container's content (scrolled) coordinates. */
export const contentPoint = (
  clientX: number,
  clientY: number,
  container: { left: number; top: number },
  scroll: { left: number; top: number }
): Point => ({
  x: clientX - container.left + scroll.left,
  y: clientY - container.top + scroll.top,
});

/** The box spanned by the press point and the current point, either way round. */
export const selectionBoxBetween = (
  start: Point,
  current: Point
): SelectionBox => ({
  x: Math.min(current.x, start.x),
  y: Math.min(current.y, start.y),
  width: Math.abs(current.x - start.x),
  height: Math.abs(current.y - start.y),
});

/**
 * True when the box overlaps the item by some area. Touching edges do not
 * count, so a box that only grazes a tile does not pick it.
 */
export const boxOverlaps = (box: SelectionBox, item: SelectionBox): boolean =>
  box.x < item.x + item.width &&
  box.x + box.width > item.x &&
  box.y < item.y + item.height &&
  box.y + box.height > item.y;
