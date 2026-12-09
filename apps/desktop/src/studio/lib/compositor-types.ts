// Types the compositor's parts share: the canvas, where things sit in the
// output, the pictures of one frame and what is drawn over them.

import type { TransitionLook } from "@/studio/lib/transition-look";
import type { ViewState } from "@/studio/lib/zoom";

export type Canvas2D =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FrameLayout {
  outputWidth: number;
  outputHeight: number;
  /** Where the screen recording is drawn. */
  video: Rect;
  /** Corner radius of the video in output pixels. */
  radius: number;
  /** Height of the drawn cursor in output pixels at zoom 1 and size 1. */
  cursorHeight: number;
  /** Margin between the camera bubble and the frame edge. */
  cameraMargin: number;
}

export interface FrameSources {
  display: CanvasImageSource | null;
  displayWidth: number;
  displayHeight: number;
  camera?: CanvasImageSource | null;
  cameraWidth?: number;
  cameraHeight?: number;
  backgroundImage?: CanvasImageSource | null;
  backgroundWidth?: number;
  backgroundHeight?: number;
}

export interface CursorFrame {
  /** Position normalized to the recording. */
  x: number;
  y: number;
  opacity: number;
  /** 1 normally, slightly below 1 while the button is held. */
  scale: number;
}

export interface ClickRing {
  x: number;
  y: number;
  /** 0 at the press, 1 when the ring has faded out. */
  progress: number;
}

export interface FrameState {
  view: ViewState;
  cursor: CursorFrame | null;
  rings: ClickRing[];
}

/** One clip's picture and its view, cursor and rings, in a transition. */
export interface SideScene {
  sources: FrameSources;
  state: FrameState;
}

/** A transition being drawn: the look of the moment and both clips. */
export interface TransitionLayers {
  look: TransitionLook;
  from: SideScene;
  to: SideScene;
}
