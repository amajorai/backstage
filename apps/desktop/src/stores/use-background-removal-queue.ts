import { sileo } from "sileo";
import { create } from "zustand";
import { generateColorBackground } from "@/lib/color-background";
import {
  createJobQueue,
  type JobItem,
  type JobQueueSlice,
} from "./create-job-queue";
import { useGalleryStore } from "./use-gallery-store";

export interface QueueItem extends JobItem {
  thumbnailId: string;
  name: string;
  operation: "remove-bg" | "add-color-bg";
  color?: string;
  stage?: string;
}

interface BackgroundRemovalQueueState extends JobQueueSlice<QueueItem> {
  addToQueue: (items: { thumbnailId: string; name: string }[]) => void;
  addColorBgToQueue: (
    items: { thumbnailId: string; name: string; color: string }[]
  ) => void;
}

/** Runs one queue item and saves the result as a new gallery thumbnail. */
async function runBackgroundJob(
  item: QueueItem,
  update: (patch: Partial<QueueItem>) => void
): Promise<undefined> {
  const { loadFullImageForId, addThumbnail } = useGalleryStore.getState();
  const fullImageUrl = await loadFullImageForId(item.thumbnailId);
  if (!fullImageUrl) {
    throw new Error("Image data not found in file storage");
  }

  if (item.operation === "add-color-bg") {
    const color = item.color ?? "#ffffff";
    const dataUrl = await generateColorBackground(fullImageUrl, color);
    await addThumbnail(dataUrl, `${item.name} (${color} bg)`);
    return;
  }

  const { runBgRemovalPipeline } = await import("@/lib/bg-removal-pipeline");
  const result = await runBgRemovalPipeline(fullImageUrl, (stage) =>
    update({ stage })
  );
  const suffix = result.kind === "gemini-only" ? "gemini bg" : "no bg";
  await addThumbnail(result.dataUrl, `${item.name} (${suffix})`);
}

export const useBackgroundRemovalQueue = create<BackgroundRemovalQueueState>()(
  (set, get) => {
    const { slice, enqueue } = createJobQueue<QueueItem>(set, get, {
      run: runBackgroundJob,
      onError: (error) =>
        sileo.error({
          title:
            error instanceof Error
              ? error.message
              : "Background removal failed",
        }),
    });
    return {
      ...slice,
      addToQueue: (items) =>
        enqueue(
          items.map(({ thumbnailId, name }) => ({
            thumbnailId,
            name,
            operation: "remove-bg" as const,
          }))
        ),
      addColorBgToQueue: (items) =>
        enqueue(
          items.map(({ thumbnailId, name, color }) => ({
            thumbnailId,
            name,
            operation: "add-color-bg" as const,
            color,
          }))
        ),
    };
  }
);
