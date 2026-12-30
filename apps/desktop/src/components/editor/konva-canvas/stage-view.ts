// Where the canvas is on the screen, and the parts of the stage its tools
// share.
import type Konva from "konva";
import { type MutableRefObject, type RefObject, useMemo, useRef } from "react";
import type { Point } from "@/lib/paint-stroke";

/** The colour of everything the editor draws around the picture. */
export const UI_COLOR = "oklch(0.685 0.169 237.323)";

/** Name of the nodes that help with editing and are not part of the picture. */
export const OVERLAY = "overlay";

export interface StageView {
  /**
   * Zoom on top of the stage, by CSS on an element around it. The stage draws
   * at `scale` and the browser enlarges that, so the size on the screen is
   * `scale * cssZoom`.
   */
  cssZoom: number;
  height: number;
  offsetX: number;
  offsetY: number;
  scale: number;
  /** Canvas units in one screen pixel. */
  screenInv: number;
  width: number;
  workspaceHeight: number;
  workspaceWidth: number;
}

export type StageEvent = Konva.KonvaEventObject<MouseEvent | TouchEvent>;

/** What a tool does between a press and its release. Points: canvas units. */
export interface Gesture {
  /** True when it did something, so the release is not a click as well. */
  end: (e: Pick<StageEvent, "evt">) => boolean;
  move: (point: Point) => void;
}

export interface StageRefs {
  container: RefObject<HTMLDivElement | null>;
  imageCache: MutableRefObject<Map<string, HTMLImageElement>>;
  stage: RefObject<Konva.Stage | null>;
  transformer: RefObject<Konva.Transformer | null>;
}

export function useStageRefs(): StageRefs {
  const container = useRef<HTMLDivElement>(null);
  const imageCache = useRef(new Map<string, HTMLImageElement>());
  const stage = useRef<Konva.Stage>(null);
  const transformer = useRef<Konva.Transformer>(null);
  return useMemo(() => ({ container, imageCache, stage, transformer }), []);
}

/** From stage pixels to canvas units. */
export const toCanvasPoint = (view: StageView, { x, y }: Point): Point => ({
  x: (x - view.offsetX) / view.scale,
  y: (y - view.offsetY) / view.scale,
});

/** Where the mouse is in the workspace, in stage pixels. */
export function workspacePoint(
  refs: StageRefs,
  { clientX, clientY }: MouseEvent,
  cssZoom: number
): Point | null {
  const rect = refs.container.current?.getBoundingClientRect();
  return rect
    ? { x: (clientX - rect.left) / cssZoom, y: (clientY - rect.top) / cssZoom }
    : null;
}

export function setCursor(refs: StageRefs, cursor: string): void {
  refs.stage.current?.container().style.setProperty("cursor", cursor);
}

/** Draws only the picture: no guides, handles or outlines. */
export function withoutOverlay<T>(
  refs: StageRefs,
  draw: (stage: Konva.Stage) => T
): T {
  const stage = refs.stage.current;
  if (!stage) {
    throw new Error("Canvas not ready");
  }
  const shown = stage.find(`.${OVERLAY}`).filter((node) => node.visible());
  for (const node of shown) {
    node.hide();
  }
  try {
    return draw(stage);
  } finally {
    for (const node of shown) {
      node.show();
    }
  }
}

/** The look of resize handles; the same size on the screen at any zoom. */
export const handleStyle = (cssZoom: number) => ({
  anchorCornerRadius: 2,
  anchorFill: "#fff",
  anchorSize: 10 / cssZoom,
  anchorStroke: UI_COLOR,
  anchorStrokeWidth: 1.5 / cssZoom,
  borderStroke: UI_COLOR,
  borderStrokeWidth: 1.5 / cssZoom,
});
