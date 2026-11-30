/** Artboard view geometry: pages side by side on a pannable, zoomable board. */

export const ARTBOARD_GAP = 80;
export const ARTBOARD_LABEL_HEIGHT = 28;
export const ARTBOARD_PADDING = 120;
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 3;
/** Top of every artboard: padding plus the label row above it. */
export const ARTBOARD_TOP = ARTBOARD_PADDING + ARTBOARD_LABEL_HEIGHT;

const WHEEL_ZOOM_STEP = 0.08;
/** Margin kept around the board when it is fitted into the view. */
const FIT_MARGIN = 40;

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Left edge of the artboard at `index` (the page count gives the add slot). */
export function artboardLeft(index: number, canvasWidth: number): number {
  return ARTBOARD_PADDING + index * (canvasWidth + ARTBOARD_GAP);
}

/** Size of the whole board: every page, the gaps, padding and labels. */
export function boardSize(
  pageCount: number,
  canvasWidth: number,
  canvasHeight: number
): Size {
  return {
    width:
      pageCount * canvasWidth +
      (pageCount - 1) * ARTBOARD_GAP +
      ARTBOARD_PADDING * 2,
    height: canvasHeight + ARTBOARD_PADDING * 2 + ARTBOARD_LABEL_HEIGHT,
  };
}

/** Zoom (at most 100%) and offset that center the whole board in the view. */
export function fitBoard(
  view: Size,
  board: Size
): { zoom: number; pan: Point } {
  const fitZoom = Math.min(
    (view.width - FIT_MARGIN) / board.width,
    (view.height - FIT_MARGIN) / board.height,
    1
  );
  const zoom = Math.max(MIN_ZOOM, fitZoom);
  return {
    zoom,
    pan: {
      x: (view.width - board.width * zoom) / 2,
      y: (view.height - board.height * zoom) / 2,
    },
  };
}

/** The zoom after one wheel step: down zooms out, up zooms in, clamped. */
export function wheelZoom(zoom: number, deltaY: number): number {
  const delta = deltaY > 0 ? -WHEEL_ZOOM_STEP : WHEEL_ZOOM_STEP;
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom + delta));
}

/** The offset that keeps `point` (view coordinates) fixed through a zoom. */
export function panForZoom(
  pan: Point,
  point: Point,
  prevZoom: number,
  nextZoom: number
): Point {
  const ratio = nextZoom / prevZoom;
  return {
    x: point.x - (point.x - pan.x) * ratio,
    y: point.y - (point.y - pan.y) * ratio,
  };
}
