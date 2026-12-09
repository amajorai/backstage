// The presets a first run starts with. They are ordinary presets: renamed,
// updated or deleted like the user's own, and never added back once the
// list has been saved.

import type { Preset } from "@/lib/presets/preset-collection";
import type { CaptionStyle } from "@/studio/presets/caption-style";
import type { LayoutLook } from "@/studio/presets/layout-look";
import {
  DEFAULT_CAMERA_SETTINGS,
  DEFAULT_CURSOR_SETTINGS,
  DEFAULT_FRAME_STYLE,
} from "@/studio/types";

const BUILT_IN_AT = "2026-12-09T00:00:00.000Z";

const builtIn = <T>(id: string, name: string, value: T): Preset<T> => ({
  id,
  name,
  createdAt: BUILT_IN_AT,
  updatedAt: BUILT_IN_AT,
  value,
});

export const builtInLayoutPresets = (): Preset<LayoutLook>[] => [
  builtIn("built-in-layout-velvet", "Velvet stage", {
    frame: {
      ...DEFAULT_FRAME_STYLE,
      background: { ...DEFAULT_FRAME_STYLE.background },
    },
    camera: { ...DEFAULT_CAMERA_SETTINGS },
    cursor: { ...DEFAULT_CURSOR_SETTINGS },
  }),
  builtIn("built-in-layout-full-frame", "Full frame", {
    frame: {
      aspect: "auto",
      background: { type: "none" },
      padding: 0,
      radius: 0,
      shadow: 0,
    },
    camera: { ...DEFAULT_CAMERA_SETTINGS, size: 0.2 },
    cursor: { ...DEFAULT_CURSOR_SETTINGS },
  }),
  builtIn("built-in-layout-vertical", "Vertical short", {
    frame: {
      aspect: "9:16",
      background: {
        type: "gradient",
        from: "#0d1f36",
        to: "#2f5d8a",
        angle: 170,
      },
      padding: 0.04,
      radius: 0.04,
      shadow: 0.5,
    },
    camera: {
      ...DEFAULT_CAMERA_SETTINGS,
      size: 0.34,
      position: { x: 0.5, y: 0.8 },
      scaleDuringZoom: 1,
    },
    cursor: { ...DEFAULT_CURSOR_SETTINGS, size: 2.2, smoothing: 0.6 },
  }),
  builtIn("built-in-layout-paper", "Paper square", {
    frame: {
      aspect: "1:1",
      background: {
        type: "gradient",
        from: "#e9dcc2",
        to: "#fbf5e9",
        angle: 180,
      },
      padding: 0.08,
      radius: 0.04,
      shadow: 0.35,
    },
    camera: { ...DEFAULT_CAMERA_SETTINGS, shape: "rounded", size: 0.24 },
    cursor: { ...DEFAULT_CURSOR_SETTINGS, style: "circle" },
  }),
];

export const builtInCaptionStylePresets = (): Preset<CaptionStyle>[] => [
  builtIn("built-in-captions-subtitles", "Subtitles", {
    position: "bottom",
    size: 0.045,
    maxWordsPerLine: 7,
  }),
  builtIn("built-in-captions-big", "Big and centred", {
    position: "middle",
    size: 0.09,
    maxWordsPerLine: 3,
  }),
  builtIn("built-in-captions-headline", "Headline", {
    position: "top",
    size: 0.065,
    maxWordsPerLine: 5,
  }),
];
