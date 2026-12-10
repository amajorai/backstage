// The typefaces captions can use. All but "system" and "mono" ship with the
// app (`caption-font-faces.ts` declares them), so a caption looks the same on
// every computer and nothing is fetched from the network. A canvas draws with
// a fallback until a face has loaded, so the preview and the export wait for
// `loadCaptionFont` first.

import type { CaptionFont, CaptionSettings } from "@/studio/types";

export interface CaptionFontSpec {
  label: string;
  /** CSS font-family list. */
  family: string;
  /** Weights the face has; a weight outside them is clamped, never faked. */
  minWeight: number;
  maxWeight: number;
  /** Shipped with the app (and so worth waiting for). */
  bundled: boolean;
}

const SYSTEM_SANS =
  'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

export const CAPTION_FONT_SPECS: Record<CaptionFont, CaptionFontSpec> = {
  system: {
    label: "System",
    family: SYSTEM_SANS,
    minWeight: 100,
    maxWeight: 900,
    bundled: false,
  },
  inter: {
    label: "Inter",
    family: `"Inter Variable", ${SYSTEM_SANS}`,
    minWeight: 100,
    maxWeight: 900,
    bundled: true,
  },
  montserrat: {
    label: "Montserrat",
    family: `"Montserrat Variable", ${SYSTEM_SANS}`,
    minWeight: 100,
    maxWeight: 900,
    bundled: true,
  },
  nunito: {
    label: "Nunito (rounded)",
    family: `"Nunito Variable", ${SYSTEM_SANS}`,
    minWeight: 200,
    maxWeight: 900,
    bundled: true,
  },
  playfair: {
    label: "Playfair (serif)",
    family: '"Playfair Display Variable", Georgia, serif',
    minWeight: 400,
    maxWeight: 900,
    bundled: true,
  },
  bebas: {
    label: "Bebas Neue",
    family: `"Bebas Neue", Impact, ${SYSTEM_SANS}`,
    minWeight: 400,
    maxWeight: 400,
    bundled: true,
  },
  anton: {
    label: "Anton",
    family: `"Anton", Impact, ${SYSTEM_SANS}`,
    minWeight: 400,
    maxWeight: 400,
    bundled: true,
  },
  mono: {
    label: "Monospace",
    family:
      'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
    minWeight: 100,
    maxWeight: 900,
    bundled: false,
  },
};

/** The weight a face really draws the style's weight with. */
export const captionFontWeight = (
  settings: Pick<CaptionSettings, "font" | "weight">
): number => {
  const spec = CAPTION_FONT_SPECS[settings.font] ?? CAPTION_FONT_SPECS.system;
  return Math.min(spec.maxWeight, Math.max(spec.minWeight, settings.weight));
};

/** The canvas `font` value for the style at a pixel size. */
export const captionFont = (
  settings: Pick<CaptionSettings, "font" | "weight">,
  fontSize: number
): string => {
  const spec = CAPTION_FONT_SPECS[settings.font] ?? CAPTION_FONT_SPECS.system;
  return `${captionFontWeight(settings)} ${fontSize}px ${spec.family}`;
};

/**
 * Resolves once the style's face can be drawn (at once for system fonts).
 * Never rejects: a face that fails to load draws with the fallback.
 */
export const loadCaptionFont = async (
  settings: Pick<CaptionSettings, "font" | "weight">
): Promise<void> => {
  const spec = CAPTION_FONT_SPECS[settings.font] ?? CAPTION_FONT_SPECS.system;
  if (!spec.bundled || typeof document === "undefined" || !document.fonts) {
    return;
  }
  try {
    await document.fonts.load(captionFont(settings, 32));
  } catch {
    // Drawn with the fallback family instead.
  }
};
