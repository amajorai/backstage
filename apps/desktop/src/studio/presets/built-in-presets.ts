// The presets a first run starts with. They are ordinary presets: renamed,
// updated or deleted like the user's own, and never added back once the
// list has been saved (the animated caption styles reach a saved list once,
// through the schema 2 migration).

import type { Preset, PresetMigration } from "@/lib/presets/preset-collection";
import { isPlainObject } from "@/lib/presets/sanitize-fields";
import {
  type CaptionStyle,
  pickCaptionStyle,
} from "@/studio/presets/caption-style";
import type { LayoutLook } from "@/studio/presets/layout-look";
import {
  DEFAULT_CAMERA_SETTINGS,
  DEFAULT_CAPTION_SETTINGS,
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

/** A caption style: the classic look with the given changes. */
const captionStyle = (changes: Partial<CaptionStyle>): CaptionStyle =>
  pickCaptionStyle({ ...DEFAULT_CAPTION_SETTINGS, ...changes });

/** The first three, from before captions had animations (preset schema 1). */
const classicCaptionStylePresets = (): Preset<CaptionStyle>[] => [
  builtIn(
    "built-in-captions-subtitles",
    "Subtitles",
    captionStyle({ position: "bottom", size: 0.045, maxWordsPerLine: 7 })
  ),
  builtIn(
    "built-in-captions-big",
    "Big and centred",
    captionStyle({ position: "middle", size: 0.09, maxWordsPerLine: 3 })
  ),
  builtIn(
    "built-in-captions-headline",
    "Headline",
    captionStyle({ position: "top", size: 0.065, maxWordsPerLine: 5 })
  ),
];

/** No plate, white heavy text with a dark outline: the social video look. */
const SOCIAL = {
  font: "montserrat",
  weight: 900,
  strokeColor: "#000000",
  strokeWidth: 0.12,
  shadow: 0.6,
  plateOpacity: 0,
} as const satisfies Partial<CaptionStyle>;

/** The animated styles added with preset schema 2. */
export const animatedCaptionStylePresets = (): Preset<CaptionStyle>[] => [
  builtIn(
    "built-in-captions-one-word",
    "One word pop",
    captionStyle({
      ...SOCIAL,
      position: "middle",
      size: 0.085,
      maxWordsPerLine: 3,
      reveal: "word",
      entrance: "pop",
      entranceMs: 180,
      uppercase: true,
    })
  ),
  builtIn(
    "built-in-captions-word-by-word",
    "Word by word",
    captionStyle({
      ...SOCIAL,
      weight: 800,
      strokeWidth: 0.1,
      size: 0.065,
      maxWordsPerLine: 4,
      reveal: "build",
      entrance: "rise",
      entranceMs: 200,
      highlight: "color",
    })
  ),
  builtIn(
    "built-in-captions-karaoke",
    "Karaoke",
    captionStyle({
      ...SOCIAL,
      font: "nunito",
      strokeWidth: 0.08,
      size: 0.06,
      maxWordsPerLine: 5,
      highlight: "spoken",
      highlightColor: "#22d3ee",
    })
  ),
  builtIn(
    "built-in-captions-highlight-box",
    "Highlight box",
    captionStyle({
      ...SOCIAL,
      weight: 800,
      strokeWidth: 0,
      shadow: 0.5,
      size: 0.06,
      maxWordsPerLine: 4,
      entrance: "pop",
      entranceMs: 160,
      highlight: "box",
      highlightColor: "#7c3aed",
      activeScale: 1.08,
      uppercase: true,
    })
  ),
  builtIn(
    "built-in-captions-bounce",
    "Bold bounce",
    captionStyle({
      ...SOCIAL,
      font: "anton",
      weight: 400,
      strokeWidth: 0.14,
      position: "middle",
      size: 0.1,
      maxWordsPerLine: 2,
      reveal: "word",
      entrance: "bounce",
      entranceMs: 260,
      uppercase: true,
      textColor: "#facc15",
    })
  ),
  builtIn(
    "built-in-captions-soft-fade",
    "Soft fade",
    captionStyle({
      font: "inter",
      weight: 600,
      shadow: 0.8,
      plateOpacity: 0,
      size: 0.05,
      maxWordsPerLine: 6,
      reveal: "build",
      entrance: "fade",
      entranceMs: 320,
    })
  ),
  builtIn(
    "built-in-captions-editorial",
    "Editorial",
    captionStyle({
      font: "playfair",
      weight: 700,
      textColor: "#111111",
      plateColor: "#ffffff",
      plateOpacity: 0.92,
      size: 0.05,
      maxWordsPerLine: 7,
      entrance: "fade",
      entranceMs: 300,
      highlight: "color",
      highlightColor: "#b45309",
    })
  ),
];

export const builtInCaptionStylePresets = (): Preset<CaptionStyle>[] => [
  ...classicCaptionStylePresets(),
  ...animatedCaptionStylePresets(),
];

/**
 * Caption style presets 1 to 2: a saved list gains the animated built-in
 * styles once (the seed only reaches a first run). Its own presets stay as
 * they are and read the new fields' defaults, which is the look they had.
 */
export const addAnimatedCaptionStyles: PresetMigration = (data) => {
  const presets: unknown[] = Array.isArray(data.presets) ? data.presets : [];
  const ids = new Set(
    presets.map((preset) => (isPlainObject(preset) ? preset.id : undefined))
  );
  return {
    ...data,
    schemaVersion: 2,
    presets: [
      ...presets,
      ...animatedCaptionStylePresets().filter((preset) => !ids.has(preset.id)),
    ],
  };
};
