// Saved text styles of the image editor, shared by every document and kept
// in the user's `presets.json`. A first run starts with three real styles.

import {
  DEFAULT_TEXT_LAYER_STYLE,
  sanitizeTextLayerStyle,
  TEXT_STYLE_PRESET_SCHEMA_VERSION,
  type TextLayerStyle,
} from "@/components/editor/text-properties/text-style";
import { createPresetStore } from "@/lib/presets/create-preset-store";
import type { Preset } from "@/lib/presets/preset-collection";

const BUILT_IN_AT = "2026-12-09T00:00:00.000Z";

const builtIn = (
  id: string,
  name: string,
  style: Partial<TextLayerStyle>
): Preset<TextLayerStyle> => ({
  id,
  name,
  createdAt: BUILT_IN_AT,
  updatedAt: BUILT_IN_AT,
  value: { ...DEFAULT_TEXT_LAYER_STYLE, ...style },
});

export const builtInTextStylePresets = (): Preset<TextLayerStyle>[] => [
  builtIn("built-in-text-title", "Bold title", {
    fontSize: 96,
    fontStyle: "bold",
    align: "center",
    lineHeight: 1.05,
    letterSpacing: -1,
    shadowColor: "rgba(0,0,0,0.45)",
    shadowBlur: 12,
    shadowOffsetY: 4,
  }),
  builtIn("built-in-text-outlined", "Outlined caption", {
    fontSize: 56,
    fontStyle: "bold",
    stroke: "#000000",
    strokeWidth: 6,
    textTransform: "uppercase",
    align: "center",
    lineHeight: 1.1,
    letterSpacing: 1,
  }),
  builtIn("built-in-text-label", "Label on plate", {
    fontSize: 40,
    fontStyle: "bold",
    fill: "#111111",
    backgroundColor: "#ffffff",
    backgroundPadding: 14,
    backgroundCornerRadius: 10,
  }),
];

export const useTextStylePresetsStore = createPresetStore<TextLayerStyle>({
  key: "textStyles",
  label: "Text style presets",
  schemaVersion: TEXT_STYLE_PRESET_SCHEMA_VERSION,
  migrations: {},
  sanitize: sanitizeTextLayerStyle,
  seed: builtInTextStylePresets,
});
