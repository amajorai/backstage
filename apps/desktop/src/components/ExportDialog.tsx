import { Button } from "@repo/ui/button";
import { toast } from "@yusufceng1z/ding-react";
import { useEffect, useState } from "react";
import { ExportDialogFrame } from "@/components/export-dialog-frame";
import {
  ExportFormatOptions,
  ExportResolutionOptions,
  ExportSlider,
} from "@/components/export-format-options";
import { ExportLayerScopeOptions } from "@/components/export-layer-scope-options";
import { ExportOutputOptions } from "@/components/export-output-options";
import { ExportPageScope } from "@/components/export-page-scope";
import { ExportPreview } from "@/components/export-preview";
import {
  ExportUpscaleOptions,
  UPSCALE_MODELS,
  type UpscaleScale,
} from "@/components/export-upscale-options";
import { ExportWatermarkNote } from "@/components/export-watermark-note";
import { useExportSource } from "@/hooks/use-export-source";
import { exportAnimatedPages } from "@/lib/export-animated";
import { clearExportFailure, showExportFailure } from "@/lib/export-failure";
import {
  type ExportFormat,
  effectiveLayerScope,
  getOutputSize,
  isAnimatedFormat,
  isImageFormat,
  type LayerScope,
  layerScopePage,
  type PageScope,
  type PixelRatio,
  planOutput,
  type SizeInput,
  selectLayers,
  selectPageIndices,
  supportsQuality,
  wantsTransparentBackground,
} from "@/lib/export-options";
import { exportPages } from "@/lib/export-pages";
import { exportThumbnails } from "@/lib/export-thumbnails";
import { click as playClick, download as playDownload } from "@/lib/sounds";
import { useRunningJob } from "@/lib/updates/running-jobs";
import { useWatermarkRequired } from "@/lib/watermark-entitlement";
import type { EditorStore } from "@/stores/use-editor-store";
import type { ThumbnailItem } from "@/stores/use-gallery-store";

interface ExportDialogProps {
  thumbnail?: ThumbnailItem;
  thumbnails?: ThumbnailItem[];
  onClose: () => void;
  /** Store of the image tab that asked: export its live, unsaved work too. */
  liveEditor?: EditorStore;
  /** Opens license activation, then this export again (free users only). */
  onRemoveWatermark?: () => void;
}

/** The first images of an export of several, as small pictures. */
function BatchPreview({ thumbnails }: { thumbnails: ThumbnailItem[] }) {
  return (
    <div className="grid grid-cols-4 gap-2 rounded-lg bg-muted/30 p-3">
      {thumbnails.slice(0, 8).map((t) => (
        <div
          className="aspect-video overflow-hidden rounded bg-muted"
          key={t.id}
        >
          {t.previewUrl && (
            <img
              alt={t.name}
              className="h-full w-full object-contain"
              src={t.previewUrl}
            />
          )}
        </div>
      ))}
      {thumbnails.length > 8 && (
        <div className="flex aspect-video items-center justify-center rounded bg-muted text-muted-foreground text-xs">
          +{thumbnails.length - 8} more
        </div>
      )}
    </div>
  );
}

export function ExportDialog({
  thumbnail,
  thumbnails,
  onClose,
  liveEditor,
  onRemoveWatermark,
}: ExportDialogProps) {
  // Free exports carry the "Made with Backstage" badge; a license removes it
  const watermark = useWatermarkRequired();
  const isBatchMode = thumbnails !== undefined && thumbnails.length > 1;
  const primaryThumbnail = thumbnail ?? thumbnails?.[0];
  const [format, setFormat] = useState<ExportFormat>("png");
  const [pixelRatio, setPixelRatio] = useState<PixelRatio>(1);
  const [transparentBackground, setTransparentBackground] = useState(false);
  const [resolution, setResolution] = useState<string>("original");
  // Null until a size is typed: Custom starts at the design's own size
  const [typedSize, setTypedSize] = useState<SizeInput | null>(null);
  const [quality, setQuality] = useState(90);
  const [fps, setFps] = useState(15);
  const [upscaleEnabled, setUpscaleEnabled] = useState(false);
  const [upscaleScale, setUpscaleScale] = useState<UpscaleScale>(2);
  const [upscaleModel, setUpscaleModel] = useState<string>(
    UPSCALE_MODELS[0].value
  );
  const [isExporting, setIsExporting] = useState(false);
  useRunningJob(isExporting, "An export");
  // Stops the export of this dialog when it closes
  const [stop] = useState(() => new AbortController());
  const { signal } = stop;
  const cancel = () => {
    stop.abort();
    onClose();
  };
  const {
    currentPageIndex,
    fullImageUrl,
    hasAnimatedLayers,
    isLoadingImage,
    isLoadingPages,
    originalDimensions,
    pages,
    selectedIndices,
    setSelectedIndices,
  } = useExportSource(primaryThumbnail, { isBatchMode, liveEditor });
  const [exportScope, setExportScope] = useState<PageScope>("all");
  const [chosenLayerScope, setLayerScope] = useState<LayerScope>("composite");
  const [selectedLayerIndex, setSelectedLayerIndex] = useState(0);
  const [selectedLayerIndices, setSelectedLayerIndices] = useState<Set<number>>(
    new Set()
  );
  // Layer Export applies to one page only (layerScopePage)
  const layerPage =
    pages && !isBatchMode
      ? layerScopePage(
          selectPageIndices(
            exportScope,
            pages.length,
            currentPageIndex,
            selectedIndices
          )
        )
      : null;
  const layerScope = effectiveLayerScope(chosenLayerScope, layerPage);
  // Layer picks are places in one page's list: a new page starts over
  useEffect(() => {
    setLayerScope("composite");
  }, [layerPage]);

  const ownSize = getOutputSize(originalDimensions, 1);
  const customSize = typedSize ?? ownSize;
  const getChosenSize = (): SizeInput => {
    if (resolution === "original") {
      return ownSize;
    }
    if (resolution === "custom") {
      return customSize;
    }
    const [w, h] = resolution.split("x").map(Number);
    return { width: w, height: h };
  };
  const { dims, fileSize, problem } = planOutput({
    box: getChosenSize(),
    format,
    pixelRatio,
    shape: isBatchMode ? null : originalDimensions,
    upscale:
      upscaleEnabled && !isBatchMode && isImageFormat(format)
        ? upscaleScale
        : 1,
  });
  const getSizeText = (): string => {
    if (!fileSize) {
      return "";
    }
    if (isBatchMode && resolution === "original") {
      return pixelRatio === 1
        ? "Each at its own size"
        : `Each at ${pixelRatio}x its own size`;
    }
    const pixels = `${fileSize.width} × ${fileSize.height} px`;
    return isBatchMode ? `Each up to ${pixels}` : pixels;
  };

  const runExport = async () => {
    if (!dims) {
      return false;
    }
    if (isBatchMode) {
      return await exportThumbnails({
        dims: resolution === "original" ? null : dims,
        fallbackSize: originalDimensions,
        format,
        pixelRatio,
        quality: quality / 100,
        signal,
        thumbnails,
        transparentBackground,
        watermark,
      });
    }
    if (!pages) {
      showExportFailure(
        "Export failed",
        new Error("The design could not be read.")
      );
      return false;
    }
    const pageIndices = selectPageIndices(
      exportScope,
      pages.length,
      currentPageIndex,
      selectedIndices
    );
    if (pageIndices.length === 0) {
      toast.error("No pages selected");
      return false;
    }
    const job = {
      dims,
      name: primaryThumbnail?.name,
      pageIndices,
      pages,
      signal,
      sourceSize: {
        width: originalDimensions.width || dims.width,
        height: originalDimensions.height || dims.height,
      },
      watermark,
    };
    if (hasAnimatedLayers && isAnimatedFormat(format)) {
      return exportAnimatedPages({ ...job, format, fps });
    }
    return exportPages({
      ...job,
      format,
      layersOf: (pageIndex) =>
        selectLayers(
          pages[pageIndex].layers,
          layerScope,
          selectedLayerIndex,
          selectedLayerIndices
        ),
      pixelRatio,
      quality: quality / 100,
      transparentBackground,
      upscale: upscaleEnabled
        ? { model: upscaleModel, scale: upscaleScale }
        : null,
    });
  };

  const chooseFormat = (next: ExportFormat) => {
    clearExportFailure();
    setFormat(next);
  };

  const handleExport = async () => {
    playDownload();
    clearExportFailure();
    setIsExporting(true);
    try {
      // Once cancelled, the dialog that is open now is another one
      if ((await runExport()) && !signal.aborted) {
        onClose();
      }
    } finally {
      setIsExporting(false);
    }
  };

  const batchTitle = `Export ${thumbnails?.length ?? 0} Thumbnails`;
  let exportLabel = "Export";
  if (isBatchMode) {
    exportLabel = batchTitle;
  } else if (exportScope !== "current") {
    exportLabel = `Export (${exportScope === "all" ? pages?.length || 1 : selectedIndices.length})`;
  }

  const footer = (
    <>
      <Button
        onClick={() => {
          playClick();
          cancel();
        }}
        variant="ghost"
      >
        Cancel
      </Button>
      <Button
        disabled={
          isExporting ||
          problem !== null ||
          (!isBatchMode &&
            (isLoadingImage ||
              isLoadingPages ||
              !fullImageUrl ||
              (exportScope === "custom" && selectedIndices.length === 0) ||
              (layerScope === "select" && selectedLayerIndices.size === 0)))
        }
        onClick={handleExport}
      >
        {isExporting ? "Exporting..." : exportLabel}
      </Button>
    </>
  );

  return (
    <ExportDialogFrame
      footer={footer}
      onClose={cancel}
      title={isBatchMode ? batchTitle : "Export Image"}
    >
      {/* Batch preview grid */}
      {isBatchMode ? (
        <BatchPreview thumbnails={thumbnails ?? []} />
      ) : (
        <ExportPreview
          alt={primaryThumbnail?.name}
          imageUrl={fullImageUrl}
          layers={pages?.[currentPageIndex]?.layers ?? null}
          loading={isLoadingImage}
          size={originalDimensions}
          transparent={wantsTransparentBackground(
            format,
            transparentBackground
          )}
          watermark={watermark}
        />
      )}

      {watermark && (
        <ExportWatermarkNote
          onRemove={
            onRemoveWatermark &&
            (() => {
              stop.abort();
              onRemoveWatermark();
            })
          }
        />
      )}

      {!isBatchMode && pages && pages.length > 1 && (
        <ExportPageScope
          currentPageIndex={currentPageIndex}
          onScopeChange={setExportScope}
          onSelectedIndicesChange={setSelectedIndices}
          pageCount={pages.length}
          scope={exportScope}
          selectedIndices={selectedIndices}
        />
      )}

      {/* Layer scope (one page, image and document formats) */}
      {pages && layerPage !== null && !isAnimatedFormat(format) && (
        <ExportLayerScopeOptions
          layers={pages[layerPage]?.layers ?? []}
          onScopeChange={setLayerScope}
          onSelectedIndexChange={setSelectedLayerIndex}
          onSelectedIndicesChange={setSelectedLayerIndices}
          scope={layerScope}
          selectedIndex={selectedLayerIndex}
          selectedIndices={selectedLayerIndices}
        />
      )}

      <ExportFormatOptions
        canExportDocuments={!isBatchMode}
        format={format}
        hasAnimatedLayers={hasAnimatedLayers}
        onFormatChange={chooseFormat}
      />

      <ExportResolutionOptions
        customSize={customSize}
        isBatchMode={isBatchMode}
        onCustomSizeChange={setTypedSize}
        onResolutionChange={setResolution}
        originalSize={originalDimensions}
        resolution={resolution}
      />

      <ExportOutputOptions
        format={format}
        onPixelRatioChange={setPixelRatio}
        onTransparentBackgroundChange={setTransparentBackground}
        pixelRatio={pixelRatio}
        sizeText={getSizeText()}
        transparentBackground={transparentBackground}
      />

      {problem && (
        <p className="text-destructive text-sm" role="alert">
          {problem}
        </p>
      )}

      {/* JPEG, WebP, and PDF pages embedded as JPEG */}
      {supportsQuality(format) && (
        <ExportSlider
          label="Quality"
          max={100}
          min={10}
          onChange={setQuality}
          step={1}
          unit="%"
          value={quality}
        />
      )}

      {isAnimatedFormat(format) && (
        <ExportSlider
          label="Frame Rate"
          max={30}
          min={5}
          onChange={setFps}
          step={5}
          unit=" fps"
          value={fps}
        />
      )}

      {/* Upscale (static formats only, not batch animated) */}
      {!isBatchMode && isImageFormat(format) && (
        <ExportUpscaleOptions
          enabled={upscaleEnabled}
          model={upscaleModel}
          onEnabledChange={setUpscaleEnabled}
          onModelChange={setUpscaleModel}
          onScaleChange={setUpscaleScale}
          scale={upscaleScale}
        />
      )}
    </ExportDialogFrame>
  );
}
