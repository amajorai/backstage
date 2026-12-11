// The typefaces titles can use (`TEXT_FONT_FAMILIES`). The bundled ones are
// the caption faces (`caption-font-faces.ts` declares them), so a title looks
// the same on every computer and nothing is fetched from the network. A
// canvas draws with a fallback until a face has loaded, so the preview and
// the export wait for `loadTitleFonts` first.

import type { TextStyle, VideoEdit } from "@/studio/types";

const SYSTEM_SANS =
  'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

interface TitleFontSpec {
  /** CSS font-family list the canvas draws with. */
  stack: string;
  /** Weights the face has; a weight outside them is clamped, never faked. */
  minWeight: number;
  maxWeight: number;
  /** Shipped with the app (and so worth waiting for). */
  bundled: boolean;
}

const bundled = (
  face: string,
  fallback: string,
  minWeight = 100,
  maxWeight = 900
): TitleFontSpec => ({
  stack: `"${face}", ${fallback}`,
  minWeight,
  maxWeight,
  bundled: true,
});

const TITLE_FONT_SPECS: Record<string, TitleFontSpec> = {
  Inter: bundled("Inter Variable", SYSTEM_SANS),
  Montserrat: bundled("Montserrat Variable", SYSTEM_SANS),
  Nunito: bundled("Nunito Variable", SYSTEM_SANS, 200, 900),
  "Playfair Display": bundled(
    "Playfair Display Variable",
    "Georgia, serif",
    400,
    900
  ),
  "Bebas Neue": bundled("Bebas Neue", `Impact, ${SYSTEM_SANS}`, 400, 400),
  Anton: bundled("Anton", `Impact, ${SYSTEM_SANS}`, 400, 400),
};

/** The spec of a family; a system font draws by its own name. */
const specOf = (family: string): TitleFontSpec =>
  TITLE_FONT_SPECS[family] ?? {
    stack: `"${family.replace(/["\\]/g, "")}", ${SYSTEM_SANS}`,
    minWeight: 100,
    maxWeight: 900,
    bundled: false,
  };

/** The weight a face really draws `fontWeight` with. */
export const titleFontWeight = (family: string, fontWeight: number): number => {
  const spec = specOf(family);
  const weight = Number.isFinite(fontWeight) ? fontWeight : 400;
  return Math.min(spec.maxWeight, Math.max(spec.minWeight, weight));
};

/** The canvas `font` value for a family, weight and style at a pixel size. */
export const titleCanvasFont = (
  style: Pick<TextStyle, "fontFamily" | "italic">,
  fontWeight: number,
  fontSize: number
): string =>
  `${style.italic ? "italic " : ""}${titleFontWeight(
    style.fontFamily,
    fontWeight
  )} ${fontSize}px ${specOf(style.fontFamily).stack}`;

/** The weights a family can draw (the inspector's weight slider). */
export const titleWeightRange = (
  family: string
): { min: number; max: number } => {
  const spec = specOf(family);
  return { min: spec.minWeight, max: spec.maxWeight };
};

/** The CSS font-family list of a family (to show its name in its face). */
export const titleFontStack = (family: string): string => specOf(family).stack;

/** True for a family that ships with the app. */
export const isBundledTitleFont = (family: string): boolean =>
  TITLE_FONT_SPECS[family]?.bundled === true;

/** Every text style on the edit's tracks. */
const textStylesOf = (edit: Pick<VideoEdit, "tracks">): TextStyle[] => {
  const styles: TextStyle[] = [];
  for (const track of edit.tracks ?? []) {
    for (const item of track.items) {
      if (item.type === "text") {
        styles.push(item.text);
      }
    }
  }
  return styles;
};

/** The distinct canvas fonts a list of styles needs loaded (size 32). */
export const titleFontsToLoad = (styles: readonly TextStyle[]): string[] => {
  const fonts = new Set<string>();
  for (const style of styles) {
    if (!isBundledTitleFont(style.fontFamily)) {
      continue;
    }
    fonts.add(titleCanvasFont(style, style.fontWeight, 32));
    if (style.subline) {
      fonts.add(titleCanvasFont(style, style.subline.fontWeight, 32));
    }
  }
  return [...fonts];
};

/**
 * Resolves once every bundled face the edit's titles use can be drawn (at
 * once without any). Never rejects: a face that fails to load draws with the
 * fallback.
 */
export const loadTitleFonts = (
  edit: Pick<VideoEdit, "tracks">
): Promise<void> => loadTitleStyleFonts(textStylesOf(edit));

/** `loadTitleFonts` for title styles (a preset's preview). Never rejects. */
export const loadTitleStyleFonts = async (
  styles: readonly TextStyle[]
): Promise<void> => {
  if (typeof document === "undefined" || !document.fonts) {
    return;
  }
  const fonts = titleFontsToLoad(styles);
  await Promise.all(
    fonts.map(async (font) => {
      try {
        await document.fonts.load(font);
      } catch {
        // Drawn with the fallback family instead.
      }
    })
  );
};
