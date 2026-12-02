/**
 * Export options of the image editor's Export dialog: formats, resolution
 * presets, page ranges, pixel ratio and transparent background. Pure, so the
 * dialog stays a thin view over these rules.
 */

export type ImageFormat = "png" | "jpeg" | "webp";
export type DocumentFormat = "pdf" | "svg";
export type AnimatedFormat = "gif" | "mp4";
export type ExportFormat = ImageFormat | DocumentFormat | AnimatedFormat;

export interface FormatInfo<T extends ExportFormat> {
  value: T;
  label: string;
  mime: string;
}

export const IMAGE_FORMATS: FormatInfo<ImageFormat>[] = [
  { value: "png", label: "PNG", mime: "image/png" },
  { value: "jpeg", label: "JPEG", mime: "image/jpeg" },
  { value: "webp", label: "WebP", mime: "image/webp" },
];

export const DOCUMENT_FORMATS: FormatInfo<DocumentFormat>[] = [
  { value: "pdf", label: "PDF", mime: "application/pdf" },
  { value: "svg", label: "SVG", mime: "image/svg+xml" },
];

export const ANIMATED_FORMATS: FormatInfo<AnimatedFormat>[] = [
  { value: "gif", label: "GIF", mime: "image/gif" },
  { value: "mp4", label: "MP4", mime: "video/mp4" },
];

/** Output size multipliers offered next to the resolution (Canva's "Size"). */
export const PIXEL_RATIOS = [1, 2, 3] as const;
export type PixelRatio = (typeof PIXEL_RATIOS)[number];

export interface Size {
  width: number;
  height: number;
}

export const isImageFormat = (format: ExportFormat): format is ImageFormat =>
  format === "png" || format === "jpeg" || format === "webp";

export const isAnimatedFormat = (
  format: ExportFormat
): format is AnimatedFormat => format === "gif" || format === "mp4";

/** Formats with an alpha channel: PNG, WebP and SVG (B38). */
export const supportsTransparency = (format: ExportFormat): boolean =>
  format === "png" || format === "webp" || format === "svg";

/** Formats rendered as pixels, where the pixel ratio applies (SVG is vector). */
export const supportsPixelRatio = (format: ExportFormat): boolean =>
  isImageFormat(format) || format === "pdf";

/** Formats with a lossy quality setting (PDF pages are embedded as JPEG). */
export const supportsQuality = (format: ExportFormat): boolean =>
  format === "jpeg" || format === "webp" || format === "pdf";

/** Every page goes into one file: PDF (all chosen pages) and single files. */
export const isMultiPageDocument = (format: ExportFormat): boolean =>
  format === "pdf";

/** The resolution scaled by the pixel ratio, rounded to whole pixels. */
export const getOutputSize = (size: Size, pixelRatio: number): Size => ({
  width: Math.max(1, Math.round(size.width * pixelRatio)),
  height: Math.max(1, Math.round(size.height * pixelRatio)),
});

/** Leave out the Background rect only when asked and the format has alpha. */
export const wantsTransparentBackground = (
  format: ExportFormat,
  transparentBackground: boolean
): boolean => transparentBackground && supportsTransparency(format);

const preset = (w: number, h: number, note?: string) => ({
  value: `${w}x${h}`,
  label: `${w} × ${h}${note ? ` (${note})` : ""}`,
});

const PRESETS_BY_RATIO: {
  ratio: number;
  presets: ReturnType<typeof preset>[];
}[] = [
  {
    ratio: 16 / 9,
    presets: [
      preset(3840, 2160, "4K"),
      preset(1920, 1080, "1080p"),
      preset(1280, 720, "720p"),
      preset(854, 480, "480p"),
    ],
  },
  {
    ratio: 9 / 16,
    presets: [
      preset(2160, 3840, "4K"),
      preset(1080, 1920, "1080p"),
      preset(720, 1280, "720p"),
      preset(480, 854, "480p"),
    ],
  },
  {
    ratio: 1,
    presets: [
      preset(2048, 2048, "2K"),
      preset(1080, 1080),
      preset(720, 720),
      preset(480, 480),
    ],
  },
  {
    ratio: 4 / 3,
    presets: [preset(1440, 1080), preset(1280, 960), preset(960, 720)],
  },
  {
    ratio: 3 / 4,
    presets: [preset(1080, 1440), preset(960, 1280), preset(720, 960)],
  },
  {
    ratio: 21 / 9,
    presets: [preset(3440, 1440, "Ultrawide"), preset(2560, 1080)],
  },
];

const RATIO_TOLERANCE = 0.05;

/** "Original", the presets for the canvas aspect ratio, then "Custom". */
export const getResolutionPresets = (
  width: number,
  height: number
): { value: string; label: string }[] => {
  const ratio = width / height;
  const match = PRESETS_BY_RATIO.find(
    (p) => Math.abs(ratio - p.ratio) < RATIO_TOLERANCE
  );
  return [
    { value: "original", label: "Original" },
    ...(match?.presets ?? []),
    { value: "custom", label: "Custom" },
  ];
};

/** "1-3, 5" to sorted zero-based page indices within 1..totalPages. */
export const parsePageRange = (input: string, totalPages: number): number[] => {
  const indices = new Set<number>();
  for (const part of input.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) {
      continue;
    }
    const [startText, endText] = trimmed.split("-");
    const start = Number.parseInt(startText, 10);
    const end = endText === undefined ? start : Number.parseInt(endText, 10);
    if (Number.isNaN(start) || Number.isNaN(end)) {
      continue;
    }
    const from = Math.max(1, Math.min(start, end));
    const to = Math.min(totalPages, Math.max(start, end));
    for (let page = from; page <= to; page++) {
      indices.add(page - 1);
    }
  }
  return [...indices].sort((a, b) => a - b);
};

/** Zero-based indices back to the "1, 3, 5" text of the range field. */
export const formatPageSelection = (indices: number[]): string =>
  indices.map((i) => i + 1).join(", ");

export type PageScope = "current" | "all" | "custom";
export type LayerScope = "composite" | "single" | "select";

/** The pages an export covers, in page order. */
export const selectPageIndices = (
  scope: PageScope,
  pageCount: number,
  currentPageIndex: number,
  customIndices: readonly number[]
): number[] => {
  if (pageCount <= 0) {
    return [];
  }
  if (scope === "all") {
    return Array.from({ length: pageCount }, (_, i) => i);
  }
  if (scope === "custom") {
    return customIndices.filter((i) => i >= 0 && i < pageCount);
  }
  return [Math.min(Math.max(0, currentPageIndex), pageCount - 1)];
};

/**
 * The page whose layers "Layer Export" lists and applies to: the only page the
 * export covers. With several pages it is null: a layer is picked by its place
 * in one page's list, which on another page is some other layer, so the
 * choice is offered for one page only and several pages export every layer.
 */
export const layerScopePage = (
  pageIndices: readonly number[]
): number | null => (pageIndices.length === 1 ? pageIndices[0] : null);

/** The layer choice an export uses: "composite" when no single page is chosen. */
export const effectiveLayerScope = (
  scope: LayerScope,
  layerPage: number | null
): LayerScope => (layerPage === null ? "composite" : scope);

/**
 * Label of the "current page" export scope, next to "All pages" and "Custom
 * range": the cover is page 1.
 */
export const currentPageScopeLabel = (currentPageIndex: number): string =>
  currentPageIndex <= 0
    ? "Current page (cover)"
    : `Current page (${currentPageIndex + 1})`;

/** The layers of a page the "Layer Export" choice keeps, in stack order. */
export const selectLayers = <T>(
  layers: readonly T[],
  scope: LayerScope,
  singleIndex: number,
  picked: ReadonlySet<number>
): T[] => {
  if (scope === "single") {
    const layer = layers[singleIndex];
    return layer === undefined ? [] : [layer];
  }
  if (scope === "select") {
    return layers.filter((_, i) => picked.has(i));
  }
  return [...layers];
};
