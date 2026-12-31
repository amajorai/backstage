// What an export works on: the pages, the picture for the preview and the size.
import { useEffect, useState } from "react";
import { renderLayersToCanvas } from "@/lib/canvas-renderer";
import type { Size } from "@/lib/export-options";
import {
  readLiveEditor,
  readSaved,
  type SourcePage,
} from "@/lib/export-source";
import { loadImage } from "@/lib/load-image";
import type { EditorStore } from "@/stores/use-editor-store";
import {
  type ThumbnailItem,
  useGalleryStore,
} from "@/stores/use-gallery-store";

async function drawPage(page: SourcePage, size: Size): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  await renderLayersToCanvas(page.layers, size.width, size.height, canvas);
  return canvas.toDataURL();
}

export function useExportSource(
  thumbnail: ThumbnailItem | undefined,
  {
    isBatchMode,
    liveEditor,
  }: { isBatchMode: boolean; liveEditor: EditorStore | undefined }
) {
  const loadFullImageForId = useGalleryStore((s) => s.loadFullImageForId);
  const [pages, setPages] = useState<SourcePage[] | null>(null);
  const [fullImageUrl, setFullImageUrl] = useState<string | null>(null);
  const [isLoadingImage, setIsLoadingImage] = useState(!isBatchMode);
  const [isLoadingPages, setIsLoadingPages] = useState(!isBatchMode);
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [originalDimensions, setOriginalDimensions] = useState<Size>({
    width: thumbnail?.canvasWidth || 1920,
    height: thumbnail?.canvasHeight || 1080,
  });

  useEffect(() => {
    if (isBatchMode || !thumbnail) {
      return;
    }
    let isCancelled = false;
    // The drawn page is what the export makes; it wins over the saved picture.
    let isDrawn = false;
    setIsLoadingImage(true);
    setIsLoadingPages(true);

    const show = (url: string, size: Size) => {
      setFullImageUrl(url);
      setOriginalDimensions(size);
      setIsLoadingImage(false);
    };

    const loadPicture = async () => {
      const url = await loadFullImageForId(thumbnail.id);
      const img = url ? await loadImage(url) : null;
      if (img && !isCancelled && !isDrawn) {
        show(img.src, { width: img.naturalWidth, height: img.naturalHeight });
      }
    };

    const loadPages = async () => {
      const source = liveEditor
        ? readLiveEditor(liveEditor)
        : await readSaved(thumbnail);
      if (isCancelled || source.pages.length === 0) {
        return;
      }
      setPages(source.pages);
      setIsLoadingPages(false);
      setCurrentPageIndex(source.startPageIndex);
      setSelectedIndices(source.pages.map((_, i) => i));
      if (!(source.size.width && source.size.height)) {
        return;
      }
      setOriginalDimensions(source.size);
      const url = await drawPage(
        source.pages[source.startPageIndex],
        source.size
      );
      if (!isCancelled) {
        isDrawn = true;
        show(url, source.size);
      }
    };

    Promise.allSettled([liveEditor ? null : loadPicture(), loadPages()]).then(
      (results) => {
        for (const result of results) {
          if (result.status === "rejected") {
            console.error("Failed to generate preview", result.reason);
          }
        }
        if (!isCancelled) {
          setIsLoadingImage(false);
          setIsLoadingPages(false);
        }
      }
    );

    return () => {
      isCancelled = true;
    };
  }, [thumbnail, isBatchMode, liveEditor, loadFullImageForId]);

  return {
    currentPageIndex,
    fullImageUrl,
    hasAnimatedLayers:
      pages?.some((page) =>
        page.layers.some((layer) => layer.type === "animated-image")
      ) ?? false,
    isLoadingImage,
    isLoadingPages,
    originalDimensions,
    pages,
    selectedIndices,
    setSelectedIndices,
  };
}
