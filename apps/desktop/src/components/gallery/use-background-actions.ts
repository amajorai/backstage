import { toast } from "@yusufceng1z/ding-react";
import { useCallback, useState } from "react";
import { generateColorBackground } from "@/lib/color-background";
import {
  type ThumbnailItem,
  useGalleryStore,
} from "@/stores/use-gallery-store";

/** A finished background job: the new image, its name and the toast text. */
interface JobResult {
  dataUrl: string;
  name: string;
  message: string;
}

/**
 * Remove-background and add-color-background for gallery thumbnails. Each
 * job shows a loading toast that turns into the result, marks the thumbnail
 * as processing, and adds the output as a new thumbnail.
 */
export function useBackgroundActions() {
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [colorBgThumbnail, setColorBgThumbnail] =
    useState<ThumbnailItem | null>(null);

  const runJob = useCallback(
    async (
      thumbnail: ThumbnailItem,
      loadingTitle: string,
      failTitle: string,
      job: (imageUrl: string, toastId: string) => Promise<JobResult>,
      onMissingImage: "dismiss" | "fail"
    ) => {
      setProcessingId(thumbnail.id);
      const toastId = toast.loading(loadingTitle);
      try {
        const { loadFullImageForId, addThumbnail } = useGalleryStore.getState();
        const imageUrl = await loadFullImageForId(thumbnail.id);
        if (!imageUrl) {
          if (onMissingImage === "fail") {
            throw new Error("Image not found");
          }
          toast.dismiss(toastId);
          return;
        }
        const result = await job(imageUrl, toastId);
        await addThumbnail(result.dataUrl, result.name);
        toast.success(result.message, { id: toastId });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : failTitle, {
          id: toastId,
        });
      } finally {
        setProcessingId(null);
      }
    },
    []
  );

  const handleRemoveBackground = useCallback(
    (e: React.MouseEvent, thumbnail: ThumbnailItem) => {
      e.stopPropagation();
      return runJob(
        thumbnail,
        "Removing background...",
        "Failed to remove background",
        async (imageUrl, toastId) => {
          const { runBgRemovalPipeline } = await import(
            "@/lib/bg-removal-pipeline"
          );
          const result = await runBgRemovalPipeline(imageUrl, (stage) =>
            toast.update(toastId, { title: stage })
          );
          const gemini = result.kind === "gemini-only";
          return {
            dataUrl: result.dataUrl,
            name: `${thumbnail.name} (${gemini ? "gemini" : "no"} bg)`,
            message: gemini
              ? "Background replaced with color"
              : "Background removed",
          };
        },
        "dismiss"
      );
    },
    [runJob]
  );

  const handleConfirmColorBg = useCallback(
    (color: string, extraPrompt: string) => {
      const thumbnail = colorBgThumbnail;
      setColorBgThumbnail(null);
      if (!thumbnail) {
        return;
      }
      return runJob(
        thumbnail,
        "Adding color background...",
        "Failed to add background",
        async (imageUrl) => ({
          dataUrl: await generateColorBackground(imageUrl, color, extraPrompt),
          name: `${thumbnail.name} (${color} bg)`,
          message: "Color background added",
        }),
        "fail"
      );
    },
    [colorBgThumbnail, runJob]
  );

  return {
    processingId,
    colorBgThumbnail,
    setColorBgThumbnail,
    handleRemoveBackground,
    handleConfirmColorBg,
  };
}
