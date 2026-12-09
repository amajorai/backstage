// "The look" of a video that a layout preset carries: the output frame
// (aspect, background, padding, corners, shadow), the camera bubble and the
// cursor. Clips, zooms, audio and captions belong to the one video and are
// never touched. Pure: capture, apply and the read of stored data.

import {
  isPlainObject,
  type PlainObject,
  readBoolean,
  readHexColor,
  readNumber,
  readObject,
  readOneOf,
  readString,
} from "@/lib/presets/sanitize-fields";
import {
  type AspectRatio,
  type BackgroundStyle,
  type CameraCorner,
  type CameraSettings,
  type CameraShape,
  type CursorSettings,
  type CursorStyle,
  DEFAULT_CAMERA_SETTINGS,
  DEFAULT_CURSOR_SETTINGS,
  DEFAULT_FRAME_STYLE,
  type FrameStyle,
  type VideoEdit,
} from "@/studio/types";

export interface LayoutLook {
  frame: FrameStyle;
  camera: CameraSettings;
  cursor: CursorSettings;
}

export const LAYOUT_PRESET_SCHEMA_VERSION = 1;

export const ASPECT_RATIOS: readonly AspectRatio[] = [
  "auto",
  "16:9",
  "9:16",
  "1:1",
  "4:3",
  "4:5",
  "21:9",
];
const CAMERA_SHAPES: readonly CameraShape[] = ["circle", "rounded", "square"];
const CAMERA_CORNERS: readonly CameraCorner[] = [
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
];
const CURSOR_STYLES: readonly CursorStyle[] = ["arrow", "circle"];

// The ranges of the Frame, Background, Camera and Cursor inspector sections.
const MAX_PADDING = 0.4;
const MAX_RADIUS = 0.5;
const MAX_BLUR = 10;
const MIN_CAMERA_SIZE = 0.08;
const MAX_CAMERA_SIZE = 0.5;
const MIN_ZOOM_SHRINK = 0.5;
const MIN_CURSOR_SIZE = 0.5;
const MAX_CURSOR_SIZE = 4;
const MAX_IDLE_HIDE_MS = 60_000;

const copyBackground = (background: BackgroundStyle): BackgroundStyle => ({
  ...background,
});

const copyLook = (look: LayoutLook): LayoutLook => ({
  frame: { ...look.frame, background: copyBackground(look.frame.background) },
  camera: {
    ...look.camera,
    ...(look.camera.position ? { position: { ...look.camera.position } } : {}),
  },
  cursor: { ...look.cursor },
});

/** The look of an edit, as a preset stores it. */
export const captureLayoutLook = (edit: VideoEdit): LayoutLook => {
  const { position, ...camera } = edit.camera;
  return copyLook({
    frame: {
      aspect: edit.frame.aspect,
      background: edit.frame.background,
      padding: edit.frame.padding,
      radius: edit.frame.radius,
      shadow: edit.frame.shadow,
    },
    // A position cleared with `undefined` is not a position.
    camera: position ? { ...camera, position } : camera,
    cursor: edit.cursor,
  });
};

/**
 * The edit with the preset's look. Everything else (clips, zooms, audio,
 * captions, media, tracks) is kept. A preset without a custom camera
 * position puts the bubble back in its corner.
 */
export const applyLayoutLook = (
  edit: VideoEdit,
  look: LayoutLook
): VideoEdit => {
  const copy = copyLook(look);
  const { position: _dropped, ...camera } = edit.camera;
  return {
    ...edit,
    frame: { ...edit.frame, ...copy.frame },
    camera: { ...camera, ...copy.camera },
    cursor: { ...edit.cursor, ...copy.cursor },
  };
};

/** The look with another background (the image moved, or was missing). */
export const withBackground = (
  look: LayoutLook,
  background: BackgroundStyle
): LayoutLook => ({
  ...look,
  frame: { ...look.frame, background: copyBackground(background) },
});

const readBackground = (value: unknown): BackgroundStyle => {
  const data = readObject(value);
  const fallback = DEFAULT_FRAME_STYLE.background;
  switch (data.type) {
    case "none":
      return { type: "none" };
    case "color":
      return { type: "color", color: readHexColor(data.color, "#000000") };
    case "gradient":
      return {
        type: "gradient",
        from: readHexColor(data.from, "#000000"),
        to: readHexColor(data.to, "#000000"),
        angle: readNumber(data.angle, 180, 0, 360),
      };
    case "image": {
      const path = readString(data.path, "");
      return path
        ? { type: "image", path, blur: readNumber(data.blur, 0, 0, MAX_BLUR) }
        : copyBackground(fallback);
    }
    default:
      return copyBackground(fallback);
  }
};

const readFrame = (value: unknown): FrameStyle => {
  const data = readObject(value);
  const defaults = DEFAULT_FRAME_STYLE;
  return {
    aspect: readOneOf(data.aspect, ASPECT_RATIOS, defaults.aspect),
    background: readBackground(data.background),
    padding: readNumber(data.padding, defaults.padding, 0, MAX_PADDING),
    radius: readNumber(data.radius, defaults.radius, 0, MAX_RADIUS),
    shadow: readNumber(data.shadow, defaults.shadow, 0, 1),
  };
};

const readPosition = (value: unknown): { x: number; y: number } | null => {
  const data = readObject(value);
  if (typeof data.x !== "number" || typeof data.y !== "number") {
    return null;
  }
  return { x: readNumber(data.x, 0.5, 0, 1), y: readNumber(data.y, 0.5, 0, 1) };
};

const readCamera = (value: unknown): CameraSettings => {
  const data = readObject(value);
  const defaults = DEFAULT_CAMERA_SETTINGS;
  const position = readPosition(data.position);
  return {
    show: readBoolean(data.show, defaults.show),
    shape: readOneOf(data.shape, CAMERA_SHAPES, defaults.shape),
    size: readNumber(
      data.size,
      defaults.size,
      MIN_CAMERA_SIZE,
      MAX_CAMERA_SIZE
    ),
    corner: readOneOf(data.corner, CAMERA_CORNERS, defaults.corner),
    ...(position ? { position } : {}),
    mirror: readBoolean(data.mirror, defaults.mirror),
    scaleDuringZoom: readNumber(
      data.scaleDuringZoom,
      defaults.scaleDuringZoom,
      MIN_ZOOM_SHRINK,
      1
    ),
  };
};

const readCursor = (value: unknown): CursorSettings => {
  const data = readObject(value);
  const defaults = DEFAULT_CURSOR_SETTINGS;
  return {
    show: readBoolean(data.show, defaults.show),
    size: readNumber(
      data.size,
      defaults.size,
      MIN_CURSOR_SIZE,
      MAX_CURSOR_SIZE
    ),
    smoothing: readNumber(data.smoothing, defaults.smoothing, 0, 1),
    style: readOneOf(data.style, CURSOR_STYLES, defaults.style),
    clickEffect: readBoolean(data.clickEffect, defaults.clickEffect),
    hideWhenIdleMs: Math.round(
      readNumber(
        data.hideWhenIdleMs,
        defaults.hideWhenIdleMs,
        0,
        MAX_IDLE_HIDE_MS
      )
    ),
  };
};

/**
 * A stored look inside the editor's limits. A part that is missing or
 * damaged reads as the default, so an old or hand-edited preset still
 * applies. Null when the value is not a look at all.
 */
export const sanitizeLayoutLook = (value: unknown): LayoutLook | null => {
  if (!(isPlainObject(value) && isPlainObject(value.frame))) {
    return null;
  }
  const data: PlainObject = value;
  return {
    frame: readFrame(data.frame),
    camera: readCamera(data.camera),
    cursor: readCursor(data.cursor),
  };
};
