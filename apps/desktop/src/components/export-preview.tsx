import { useEffect, useState } from "react";
import { SkeletonBox } from "@/components/shared/loading-skeleton";
import type { Size } from "@/lib/export-options";
import {
  CHECKERBOARD_STYLE,
  renderTransparentPreview,
  watermarkPreview,
} from "@/lib/export-preview";
import { logger } from "@/lib/logger";
import type { Layer } from "@/stores/use-editor-store";

/**
 * The page without its background while "Transparent background" applies,
 * null otherwise or until it is drawn.
 */
const useTransparentPreview = (
  layers: Layer[] | null,
  size: Size,
  enabled: boolean
): string | null => {
  const [url, setUrl] = useState<string | null>(null);
  const { width, height } = size;
  useEffect(() => {
    setUrl(null);
    if (!(enabled && layers)) {
      return;
    }
    let cancelled = false;
    renderTransparentPreview(layers, { width, height })
      .then((next) => {
        if (!cancelled) {
          setUrl(next);
        }
      })
      .catch((err) => {
        logger.error({ err }, "[Export] Transparent preview failed");
      });
    return () => {
      cancelled = true;
    };
  }, [layers, width, height, enabled]);
  return url;
};

/** `src` with the free-version badge on it while `enabled`, else `src`. */
const useWatermarkedPreview = (
  src: string | null,
  enabled: boolean
): string | null => {
  const [marked, setMarked] = useState<{ from: string; url: string } | null>(
    null
  );
  useEffect(() => {
    if (!(enabled && src)) {
      return;
    }
    let cancelled = false;
    watermarkPreview(src)
      .then((url) => {
        if (!cancelled) {
          setMarked({ from: src, url });
        }
      })
      .catch((err) => {
        logger.error({ err }, "[Export] Watermark preview failed");
      });
    return () => {
      cancelled = true;
    };
  }, [src, enabled]);
  if (!(enabled && src)) {
    return src;
  }
  // Until the badge is drawn on this source, show nothing new (no flash of
  // an unmarked preview that the file will not match).
  return marked?.from === src ? marked.url : null;
};

interface ExportPreviewProps {
  loading: boolean;
  /** The page as it looks with its background (or the flat image). */
  imageUrl: string | null;
  alt?: string;
  /** Layers of the previewed page, for the transparent preview. */
  layers: Layer[] | null;
  size: Size;
  /** The chosen format will leave out the page background. */
  transparent: boolean;
  /** The export will carry the free-version badge: show it. */
  watermark?: boolean;
}

/** The page preview at the top of the Export dialog. */
export function ExportPreview({
  loading,
  imageUrl,
  alt,
  layers,
  size,
  transparent,
  watermark = false,
}: ExportPreviewProps) {
  const transparentUrl = useTransparentPreview(layers, size, transparent);
  const plainSrc = transparent && transparentUrl ? transparentUrl : imageUrl;
  const src = useWatermarkedPreview(plainSrc, watermark);
  const drawing = watermark && !!plainSrc && !src;
  return (
    <div
      className="flex aspect-video items-center justify-center overflow-hidden rounded-lg bg-black"
      data-transparent={transparent && transparentUrl ? "true" : undefined}
      style={transparent && transparentUrl ? CHECKERBOARD_STYLE : undefined}
    >
      {loading || drawing ? (
        <SkeletonBox height="100%" radius={0} width="100%" />
      ) : src ? (
        <img alt={alt} className="h-full w-full object-contain" src={src} />
      ) : (
        <span className="text-muted-foreground text-sm">
          Failed to load image
        </span>
      )}
    </div>
  );
}
