// The video editor's saved presets, shared by every project and kept in the
// user's `presets.json`: layouts (the look of a video), caption styles and
// title styles. The built-in title designs are not stored: they are always
// offered beside the saved ones (`built-in-titles.ts`).

import { createPresetStore } from "@/lib/presets/create-preset-store";
import {
  addAnimatedCaptionStyles,
  builtInCaptionStylePresets,
  builtInLayoutPresets,
} from "@/studio/presets/built-in-presets";
import {
  CAPTION_STYLE_PRESET_SCHEMA_VERSION,
  type CaptionStyle,
  sanitizeCaptionStyle,
} from "@/studio/presets/caption-style";
import {
  LAYOUT_PRESET_SCHEMA_VERSION,
  type LayoutLook,
  sanitizeLayoutLook,
} from "@/studio/presets/layout-look";
import {
  sanitizeTitleStyle,
  TITLE_STYLE_PRESET_SCHEMA_VERSION,
  type TitleStyle,
} from "@/studio/presets/title-style";

export const useLayoutPresetsStore = createPresetStore<LayoutLook>({
  key: "videoLayouts",
  label: "Layout presets",
  schemaVersion: LAYOUT_PRESET_SCHEMA_VERSION,
  migrations: {},
  sanitize: sanitizeLayoutLook,
  seed: builtInLayoutPresets,
});

export const useCaptionStylePresetsStore = createPresetStore<CaptionStyle>({
  key: "captionStyles",
  label: "Caption style presets",
  schemaVersion: CAPTION_STYLE_PRESET_SCHEMA_VERSION,
  migrations: { 1: addAnimatedCaptionStyles },
  sanitize: sanitizeCaptionStyle,
  seed: builtInCaptionStylePresets,
});

export const useTitleStylePresetsStore = createPresetStore<TitleStyle>({
  key: "titleStyles",
  label: "Title presets",
  schemaVersion: TITLE_STYLE_PRESET_SCHEMA_VERSION,
  migrations: {},
  sanitize: sanitizeTitleStyle,
  seed: () => [],
});
