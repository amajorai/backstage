/**
 * Export options of the image editor's Export dialog: formats, resolution
 * presets, page ranges, pixel ratio and transparent background. Pure, so the
 * dialog stays a thin view over these rules.
 */
import { getExportLayers } from "@/lib/export-layers";
import { getGroupDescendants } from "@/lib/layer-geometry";
import type { Layer } from "@/stores/use-editor-store";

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

/** A size as it is typed: a side is `null` while its field is empty. */
export interface SizeInput {
  width: number | null;
  height: number | null;
}

/**
 * The largest size with the proportions of `shape` inside `box`, so a chosen
 * size never stretches a picture. A box that is only a pixel off because its
 * sides are whole numbers (854 x 480 for 16:9) keeps its long side. The sides
 * can have a fraction: `getOutputSize` makes them whole after the pixel ratio.
 */
export const fitSize = (shape: Size, box: Size): Size => {
  if (!(shape.width > 0 && shape.height > 0)) {
    return box;
  }
  const byWidth = {
    width: box.width,
    height: (box.width * shape.height) / shape.width,
  };
  const byHeight = {
    width: (box.height * shape.width) / shape.height,
    height: box.height,
  };
  const [byLongSide, byShortSide] =
    shape.width >= shape.height ? [byWidth, byHeight] : [byHeight, byWidth];
  const isInside =
    Math.round(byLongSide.width) <= box.width &&
    Math.round(byLongSide.height) <= box.height;
  return isInside ? byLongSide : byShortSide;
};

/** One side as typed, and the other side that keeps the proportions. */
export const linkSize = (
  shape: Size,
  side: keyof Size,
  value: number | null
): SizeInput => {
  if (value === null) {
    return { width: null, height: null };
  }
  return side === "width"
    ? {
        width: value,
        height: Math.round((value * shape.height) / shape.width),
      }
    : {
        width: Math.round((value * shape.width) / shape.height),
        height: value,
      };
};

/** Every web view makes a canvas up to this side and this many pixels. */
const MAX_CANVAS_SIDE = 32_767;
const MAX_CANVAS_PIXELS = 16_384 * 16_384;
/** The WebP format holds no longer side. */
const MAX_WEBP_SIDE = 16_383;

const isWholeSize = (size: SizeInput): size is Size =>
  [size.width, size.height].every(
    (side) => side !== null && Number.isInteger(side) && side >= 1
  );

/** Why no file of this size can be made, or `null`. */
const tooLargeProblem = (
  { width, height }: Size,
  format: ExportFormat
): string | null => {
  // SVG is text: it needs no canvas of its size
  if (format === "svg") {
    return null;
  }
  const side = Math.max(width, height);
  if (side > MAX_CANVAS_SIDE || width * height > MAX_CANVAS_PIXELS) {
    return "This size is too large to export. Choose a smaller one.";
  }
  if (format === "webp" && side > MAX_WEBP_SIDE) {
    return `A WebP file can be at most ${MAX_WEBP_SIDE} pixels wide or high. Choose a smaller size or PNG.`;
  }
  return null;
};

export interface OutputPlan {
  /** The size before the pixel ratio, `null` when no size is chosen. */
  dims: Size | null;
  /** Pixel size of the file. */
  fileSize: Size | null;
  /** Why the size cannot be exported, or `null`. */
  problem: string | null;
}

/** What the chosen size gives for a design of the proportions of `shape`. */
export const planOutput = ({
  box,
  format,
  pixelRatio,
  shape,
  upscale = 1,
}: {
  box: SizeInput;
  format: ExportFormat;
  pixelRatio: number;
  /** `null` for several images: each one is fitted into the box by itself. */
  shape: Size | null;
  upscale?: number;
}): OutputPlan => {
  if (!isWholeSize(box)) {
    return {
      dims: null,
      fileSize: null,
      problem: "Width and height must be whole numbers, 1 or more.",
    };
  }
  const fitted = shape ? fitSize(shape, box) : box;
  const hasPixelRatio = supportsPixelRatio(format);
  const fileSize = getOutputSize(
    getOutputSize(fitted, hasPixelRatio ? pixelRatio : 1),
    upscale
  );
  return {
    dims: hasPixelRatio ? fitted : getOutputSize(fitted, 1),
    fileSize,
    problem: tooLargeProblem(fileSize, format),
  };
};

/** Leave out the Background rect only when asked and the format has alpha. */
export const wantsTransparentBackground = (
  format: ExportFormat,
  transparentBackground: boolean
): boolean => transparentBackground && supportsTransparency(format);

const preset = (width: number, height: number, note?: string) => ({
  width,
  height,
  note,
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

/**
 * "Original", the presets for the canvas aspect ratio, then "Custom". A preset
 * is named by the size that this canvas gets from it; for several images
 * (`isBatch`) by the size that each of them has to fit in.
 */
export const getResolutionPresets = (
  width: number,
  height: number,
  isBatch = false
): { value: string; label: string }[] => {
  const ratio = width / height;
  const match = PRESETS_BY_RATIO.find(
    (p) => Math.abs(ratio - p.ratio) < RATIO_TOLERANCE
  );
  return [
    { value: "original", label: "Original" },
    ...(match?.presets ?? []).map((p) => {
      const size = isBatch
        ? p
        : getOutputSize(fitSize({ width, height }, p), 1);
      return {
        value: `${p.width}x${p.height}`,
        label: `${size.width} × ${size.height}${p.note ? ` (${p.note})` : ""}`,
      };
    }),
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

/** The layer, or for a group everything in it: the header draws nothing. */
const withGroupContent = (
  layers: readonly Layer[],
  layer: Layer | undefined
): Layer[] => {
  if (layer?.type === "group") {
    return getGroupDescendants(layers, layer.id);
  }
  return layer ? [layer] : [];
};

/**
 * Places of the layers that "Layer Export" offers. Each one draws something,
 * so no choice makes an empty file. A group is offered as a single choice;
 * among the picks its layers have their own rows.
 */
export const layerChoices = (
  layers: readonly Layer[],
  scope: "single" | "select"
): number[] => {
  const drawn = new Set(getExportLayers(layers));
  return layers.flatMap((layer, i) => {
    const isOffered =
      (scope === "single" || layer.type !== "group") &&
      withGroupContent(layers, layer).some((l) => drawn.has(l));
    return isOffered ? [i] : [];
  });
};

/** The layers of a page the "Layer Export" choice keeps, in stack order. */
export const selectLayers = (
  layers: readonly Layer[],
  scope: LayerScope,
  singleIndex: number,
  picked: ReadonlySet<number>
): Layer[] => {
  if (scope === "composite") {
    return [...layers];
  }
  const chosen =
    scope === "single"
      ? withGroupContent(layers, layers[singleIndex])
      : layers.filter((_, i) => picked.has(i));
  // The choice can leave out the hidden group that hides one of these
  const drawn = new Set(getExportLayers(layers));
  return chosen.filter((l) => drawn.has(l));
};
