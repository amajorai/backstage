import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { Size } from "@/lib/export-options";
import {
  CHECKERBOARD_STYLE,
  renderTransparentPreview,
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
}

/** The page preview at the top of the Export dialog. */
export function ExportPreview({
  loading,
  imageUrl,
  alt,
  layers,
  size,
  transparent,
}: ExportPreviewProps) {
  const transparentUrl = useTransparentPreview(layers, size, transparent);
  const src = transparent && transparentUrl ? transparentUrl : imageUrl;
  return (
    <div
      className="flex aspect-video items-center justify-center overflow-hidden rounded-lg bg-black"
      data-transparent={transparent && transparentUrl ? "true" : undefined}
      style={transparent && transparentUrl ? CHECKERBOARD_STYLE : undefined}
    >
      {loading ? (
        <Loader2 className="size-8 animate-spin text-muted-foreground" />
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
