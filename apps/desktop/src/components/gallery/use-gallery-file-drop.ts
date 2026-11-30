import { useCallback, useRef, useState } from "react";
import { sileo } from "sileo";
import {
  loadDroppedImageFiles,
  openAndLoadImages,
} from "@/lib/image-file-utils";
import { useGalleryStore } from "@/stores/use-gallery-store";
import { splitDroppedFiles } from "@/studio/lib/import-video";
import { importDroppedVideos } from "@/studio/studio-actions";

/**
 * Adding images to the gallery: the file picker and dropping image or video
 * files onto the gallery, with the drag-over overlay state.
 */
export function useGalleryFileDrop() {
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const dragCounterRef = useRef(0);
  const addThumbnail = useGalleryStore((s) => s.addThumbnail);

  const handleAddImage = useCallback(async () => {
    const images = await openAndLoadImages();
    for (const { dataUrl, fileName } of images) {
      addThumbnail(dataUrl, fileName);
    }
  }, [addThumbnail]);

  const handleFileDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      dragCounterRef.current = 0;
      setIsDraggingFiles(false);
      if (!e.dataTransfer.files.length) {
        return;
      }
      // Video files become video projects; the rest goes to the image loader.
      const { videos, others } = splitDroppedFiles(
        Array.from(e.dataTransfer.files)
      );
      if (videos.length > 0) {
        importDroppedVideos(videos).catch(() => undefined);
      }
      if (others.length === 0) {
        return;
      }
      const images = await loadDroppedImageFiles(others);
      for (const { dataUrl, fileName } of images) {
        await addThumbnail(dataUrl, fileName);
      }
      if (images.length > 0) {
        sileo.success({
          title: `Added ${images.length} image${images.length > 1 ? "s" : ""} to gallery`,
        });
      }
    },
    [addThumbnail]
  );

  const handleDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) {
      return;
    }
    dragCounterRef.current += 1;
    setIsDraggingFiles(true);
  };

  const handleDragLeave = () => {
    dragCounterRef.current -= 1;
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0;
      setIsDraggingFiles(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("Files")) {
      e.preventDefault();
    }
  };

  return {
    isDraggingFiles,
    handleAddImage,
    handleFileDrop,
    handleDragEnter,
    handleDragLeave,
    handleDragOver,
  };
}
