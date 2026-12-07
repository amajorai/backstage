import { create } from "zustand";
import { generateThumbnailName } from "@/lib/ai-providers/rename";
import {
  createJobQueue,
  type JobItem,
  type JobQueueSlice,
  type JobStatus,
} from "./create-job-queue";
import { useGalleryStore } from "./use-gallery-store";

export type AutoRenameStatus = JobStatus;

export interface AutoRenameItem extends JobItem {
  thumbnailId: string;
  name: string;
  /** The name the image was given. */
  result?: string;
}

interface AutoRenameQueueState extends JobQueueSlice<AutoRenameItem> {
  addToQueue: (items: { thumbnailId: string; name: string }[]) => void;
}

/** Runs one queue item: names the image and saves the name in the gallery. */
async function runRenameJob(
  item: AutoRenameItem
): Promise<Partial<AutoRenameItem>> {
  const { loadFullImageForId, updateThumbnailName } =
    useGalleryStore.getState();
  const fullImage = await loadFullImageForId(item.thumbnailId);
  if (!fullImage) {
    throw new Error("Image not found");
  }
  // Runs on the provider or agent chosen for text in Settings > AI.
  const generatedName = await generateThumbnailName(fullImage);
  await updateThumbnailName(item.thumbnailId, generatedName);
  return { result: generatedName };
}

export const useAutoRenameQueue = create<AutoRenameQueueState>()((set, get) => {
  const { slice, enqueue } = createJobQueue<AutoRenameItem>(set, get, {
    run: runRenameJob,
  });
  return {
    ...slice,
    addToQueue: (items) =>
      enqueue(items.map(({ thumbnailId, name }) => ({ thumbnailId, name }))),
  };
});
