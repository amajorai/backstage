import { useCallback, useState } from "react";
import { sileo } from "sileo";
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

// sileo's typings miss the `id` used to update a toast in place.
const updateToast = (
  show: typeof sileo.show | typeof sileo.success | typeof sileo.error,
  options: Record<string, unknown>
) => show(options as never);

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
      const toastId = sileo.show({
        title: loadingTitle,
        type: "loading",
        duration: null,
      }) as string;
      try {
        const { loadFullImageForId, addThumbnail } = useGalleryStore.getState();
        const imageUrl = await loadFullImageForId(thumbnail.id);
        if (!imageUrl) {
          if (onMissingImage === "fail") {
            throw new Error("Image not found");
          }
          sileo.dismiss(toastId);
          return;
        }
        const result = await job(imageUrl, toastId);
        await addThumbnail(result.dataUrl, result.name);
        updateToast(sileo.success, { title: result.message, id: toastId });
      } catch (error) {
        updateToast(sileo.error, {
          title: error instanceof Error ? error.message : failTitle,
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
            updateToast(sileo.show, {
              title: stage,
              type: "loading",
              duration: null,
              id: toastId,
            })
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
