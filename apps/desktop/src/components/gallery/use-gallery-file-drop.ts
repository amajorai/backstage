import { toast } from "@yusufceng1z/ding-react";
import { useCallback, useRef, useState } from "react";
import { addImages } from "@/components/gallery/add-images";
import { reportNotAdded } from "@/components/gallery/report-not-added";
import {
  loadDroppedImageFiles,
  openAndLoadImages,
} from "@/lib/image-file-utils";
import {
  splitDroppedFiles,
  unsupportedDropMessage,
} from "@/studio/lib/import-video";
import { importDroppedVideos } from "@/studio/studio-actions";

/** One dropped file as a data URL. Throws when it cannot be read. */
async function readDroppedImage(file: File): Promise<string> {
  const [image] = await loadDroppedImageFiles([file]);
  if (!image) {
    throw new Error("The dropped file could not be read");
  }
  return image.dataUrl;
}

/**
 * Adding images to the gallery: the file picker and dropping image or video
 * files onto the gallery, with the drag-over overlay state. Other files get
 * a warning that names them.
 */
export function useGalleryFileDrop() {
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const dragCounterRef = useRef(0);

  const handleAddImage = useCallback(async () => {
    const images = await openAndLoadImages();
    const { failed } = await addImages(
      images.map(({ dataUrl, fileName }) => ({
        name: fileName,
        load: () => dataUrl,
      }))
    );
    reportNotAdded(failed);
  }, []);

  const handleFileDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current = 0;
    setIsDraggingFiles(false);
    if (!e.dataTransfer.files.length) {
      return;
    }
    // Video files become video projects, images go to the image loader,
    // anything else is named in a warning instead of vanishing.
    const dropped = splitDroppedFiles(Array.from(e.dataTransfer.files));
    if (dropped.videos.length > 0) {
      importDroppedVideos(dropped.videos).catch(() => undefined);
    }
    const notAdded = unsupportedDropMessage(
      dropped.unsupported.map((file) => file.name)
    );
    if (notAdded) {
      toast.warning("Only images and videos can be dropped here", {
        description: notAdded,
      });
    }
    if (dropped.images.length === 0) {
      return;
    }
    const { added, failed } = await addImages(
      dropped.images.map((file) => ({
        name: file.name,
        load: () => readDroppedImage(file),
      }))
    );
    if (added > 0) {
      toast.success(`Added ${added} image${added > 1 ? "s" : ""} to gallery`);
    }
    reportNotAdded(failed);
  }, []);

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
