/** Paint values that are not a concrete color the user could change. */
const SKIP_VALUES = new Set([
  "none",
  "transparent",
  "currentcolor",
  "inherit",
  "initial",
  "unset",
]);

/** fill="..." and stroke="..." attributes, then fill: and stroke: in styles. */
const COLOR_PATTERNS = [
  /(?:fill|stroke)="([^"]+)"/g,
  /(?:fill|stroke)\s*:\s*([^;}"'\s]+)/g,
];

/** The forms a color is written in that applySvgColorMap rewrites. */
const PAINT_FORMS = [
  (color: string) => `fill="${color}"`,
  (color: string) => `stroke="${color}"`,
  (color: string) => `fill:${color}`,
  (color: string) => `stroke:${color}`,
  (color: string) => `fill: ${color}`,
  (color: string) => `stroke: ${color}`,
];

function isSkippedColor(color: string): boolean {
  const lower = color.toLowerCase().trim();
  return (
    lower === "" ||
    SKIP_VALUES.has(lower) ||
    lower.startsWith("url(") ||
    lower.startsWith("var(")
  );
}

/** Lower case, with 3 digit hex expanded to 6 digits. */
function normalizeColor(color: string): string {
  const trimmed = color.trim();
  if (trimmed.startsWith("#") && trimmed.length === 4) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return trimmed.toLowerCase();
}

/** The distinct fill and stroke colors of an SVG, in order of appearance. */
export function extractSvgColors(svgString: string): string[] {
  const colors = new Set<string>();
  for (const pattern of COLOR_PATTERNS) {
    for (const match of svgString.matchAll(pattern)) {
      const color = match[1].trim();
      if (!isSkippedColor(color)) {
        colors.add(normalizeColor(color));
      }
    }
  }
  return [...colors];
}

/** The SVG with each original color in `colorMap` replaced by its new color. */
export function applySvgColorMap(
  svgString: string,
  colorMap: Record<string, string>
): string {
  let result = svgString;
  for (const [original, replacement] of Object.entries(colorMap)) {
    if (original === replacement) {
      continue;
    }
    for (const form of PAINT_FORMS) {
      result = result.replaceAll(form(original), form(replacement));
    }
  }
  return result;
}
