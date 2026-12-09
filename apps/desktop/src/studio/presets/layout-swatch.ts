// Geometry and wording of the small preview of a layout preset. The frame and
// the camera bubble go through the compositor's own layout, so the swatch
// shows the same proportions as the player and the export. Pure.

import {
  cameraRect,
  layoutFrame,
  resolveOutputSize,
} from "@/studio/lib/compositor";
import { IDENTITY_VIEW } from "@/studio/lib/zoom";
import type { LayoutLook } from "@/studio/presets/layout-look";
import type { BackgroundStyle, CameraShape } from "@/studio/types";

/** A screen recording is usually 16:9; the swatch assumes one. */
const SAMPLE_DISPLAY = { width: 1920, height: 1080 };
const LAYOUT_HEIGHT = 1080;

const CAMERA_RADIUS: Record<CameraShape, number> = {
  circle: 0.5,
  rounded: 0.22,
  square: 0.04,
};

export interface SwatchBox {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}

export interface LayoutSwatchGeometry {
  width: number;
  height: number;
  video: SwatchBox;
  camera: SwatchBox | null;
  /** Opacity of the video's drop shadow, 0 for none. */
  shadow: number;
}

const round = (value: number): number => Math.round(value * 10) / 10;

const scaled = (
  rect: { x: number; y: number; width: number; height: number },
  scale: number,
  radius: number
): SwatchBox => ({
  x: round(rect.x * scale),
  y: round(rect.y * scale),
  width: round(rect.width * scale),
  height: round(rect.height * scale),
  radius: round(radius * scale),
});

/** Where the video and the camera bubble sit in a swatch of at most `maxWidth` by `maxHeight`. */
export const layoutSwatchGeometry = (
  look: LayoutLook,
  maxWidth: number,
  maxHeight: number
): LayoutSwatchGeometry => {
  const output = resolveOutputSize(
    look.frame.aspect,
    SAMPLE_DISPLAY.width,
    SAMPLE_DISPLAY.height,
    LAYOUT_HEIGHT
  );
  const layout = layoutFrame(
    look.frame,
    output.width,
    output.height,
    SAMPLE_DISPLAY.width,
    SAMPLE_DISPLAY.height
  );
  const scale = Math.min(maxWidth / output.width, maxHeight / output.height);
  const bubble = cameraRect(layout, look.camera, IDENTITY_VIEW);
  return {
    width: round(output.width * scale),
    height: round(output.height * scale),
    video: scaled(layout.video, scale, layout.radius),
    camera: bubble
      ? scaled(bubble, scale, bubble.width * CAMERA_RADIUS[look.camera.shape])
      : null,
    shadow: look.frame.background.type === "none" ? 0 : look.frame.shadow,
  };
};

/** CSS `background` of a swatch; an image comes in as an already resolved URL. */
export const swatchBackground = (
  background: BackgroundStyle,
  imageUrl: string | null
): string => {
  switch (background.type) {
    case "color":
      return background.color;
    case "gradient":
      return `linear-gradient(${background.angle}deg, ${background.from}, ${background.to})`;
    case "image":
      return imageUrl
        ? `center / cover no-repeat url("${imageUrl}")`
        : "var(--muted)";
    default:
      return "transparent";
  }
};

const BACKGROUND_WORDS: Record<BackgroundStyle["type"], string> = {
  none: "no background",
  color: "colour",
  gradient: "gradient",
  image: "image",
};

/** One line under the preset's name, for example "16:9, gradient, camera". */
export const describeLayoutLook = (look: LayoutLook): string => {
  const aspect = look.frame.aspect === "auto" ? "Auto size" : look.frame.aspect;
  const parts = [aspect, BACKGROUND_WORDS[look.frame.background.type]];
  parts.push(look.camera.show ? `${look.camera.shape} camera` : "no camera");
  return parts.join(", ");
};
