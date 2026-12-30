// Putting images on the canvas: from the gallery, the icon picker or dropped
// files.
import { toast } from "@yusufceng1z/ding-react";
import { type DragEvent, useRef, useState } from "react";
import { updateNewLayer } from "@/components/editor/new-layer-placement";
import type { Size } from "@/lib/export-options";
import type { LoadedImageFile } from "@/lib/image-file-utils";
import { loadImage } from "@/lib/load-image";
import { useEditorStoreApi } from "@/stores/editor-store-context";
import { useGalleryStore } from "@/stores/use-gallery-store";

const hasFiles = (e: DragEvent): boolean =>
  e.dataTransfer.types.includes("Files");

export function useAddImages() {
  const editorStore = useEditorStoreApi();
  const addThumbnail = useGalleryStore((s) => s.addThumbnail);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const dragDepth = useRef(0);

  /** At most 40% of the canvas, so a new image never covers it. */
  const fitted = ({ height, width }: Size): [number, number] => {
    const { canvasHeight, canvasWidth } = editorStore.getState();
    const max = Math.min(canvasWidth, canvasHeight) * 0.4;
    const scale = Math.min(1, max / Math.max(width, height));
    return [width * scale, height * scale];
  };

  const addImage = async (dataUrl: string) => {
    const img = await loadImage(dataUrl);
    editorStore.getState().addImageLayer(dataUrl, ...fitted(img));
  };

  const addFile = async ({ dataUrl, kind, svgString }: LoadedImageFile) => {
    if (kind === "svg" && svgString) {
      const { parseSvgDimensions } = await import("@/lib/svgl");
      const size = fitted(parseSvgDimensions(svgString));
      editorStore.getState().addSvgLayer(svgString, ...size);
    } else {
      // A file that is not an image after all is skipped
      await addImage(dataUrl).catch(() => undefined);
    }
  };

  const onDrop = async (e: DragEvent) => {
    e.preventDefault();
    dragDepth.current = 0;
    setIsDraggingFiles(false);
    const { files } = e.dataTransfer;
    if (files.length === 0) {
      return;
    }
    const { loadDroppedImageFiles } = await import("@/lib/image-file-utils");
    const images = await loadDroppedImageFiles(files);
    for (const image of images) {
      await addThumbnail(image.dataUrl, image.fileName);
      await addFile(image);
    }
    if (images.length > 0) {
      toast.success(
        `Added ${images.length} image${images.length > 1 ? "s" : ""}`
      );
    }
  };

  return {
    addIcon: async (dataUrl: string) => {
      const { naturalHeight, naturalWidth } = await loadImage(dataUrl);
      editorStore
        .getState()
        .addImageLayer(dataUrl, naturalWidth, naturalHeight);
      updateNewLayer(editorStore, { name: "Icon" });
    },
    addImage,
    dropZone: {
      onDragEnter: (e: DragEvent) => {
        if (hasFiles(e)) {
          dragDepth.current += 1;
          setIsDraggingFiles(true);
        }
      },
      onDragLeave: () => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) {
          setIsDraggingFiles(false);
        }
      },
      onDragOver: (e: DragEvent) => {
        if (hasFiles(e)) {
          e.preventDefault();
        }
      },
      onDrop,
    },
    isDraggingFiles,
  };
}
