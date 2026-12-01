import { create } from "zustand";
import { acpPrompt } from "@/lib/acp-client";
import { generateThumbnailName } from "@/lib/gemini-rename";
import { getGeminiApiKey } from "@/lib/gemini-store";
import {
  createJobQueue,
  type JobItem,
  type JobQueueSlice,
  type JobStatus,
} from "./create-job-queue";
import { useAppSettingsStore } from "./use-app-settings-store";
import { useGalleryStore } from "./use-gallery-store";

const ACP_RENAME_PROMPT =
  "Generate a concise, descriptive title for this YouTube thumbnail image. Return ONLY the title text, nothing else. Max 60 characters.";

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

/** Names one image with the chosen agent, or Gemini without one. */
async function nameImage(fullImage: string): Promise<string> {
  const { acpAgents, acpTextGenAgentId } = useAppSettingsStore.getState();
  const activeAgent = acpTextGenAgentId
    ? acpAgents.find((a) => a.id === acpTextGenAgentId)
    : null;

  if (activeAgent) {
    // Extract base64 data from data URL (strip "data:image/...;base64," prefix)
    const commaIdx = fullImage.indexOf(",");
    const base64Data =
      commaIdx >= 0 ? fullImage.slice(commaIdx + 1) : fullImage;
    const mimeMatch = fullImage.match(/^data:([^;]+);/);
    const mimeType = mimeMatch ? mimeMatch[1] : "image/webp";
    return acpPrompt(activeAgent, ACP_RENAME_PROMPT, base64Data, mimeType);
  }

  const apiKey = await getGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      "No AI configured: add an agent in Settings → Agents or set a Gemini API key"
    );
  }
  return generateThumbnailName(apiKey, fullImage);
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
  const generatedName = await nameImage(fullImage);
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
