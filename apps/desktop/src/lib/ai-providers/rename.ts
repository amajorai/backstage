import { cleanTitle, RENAME_PROMPT } from "./parse";
import { generateFeatureText } from "./text";

/** A title for a thumbnail, on the provider or agent chosen for text in Settings > AI. */
export const generateThumbnailName = async (
  imageDataUrl: string
): Promise<string> => {
  const raw = await generateFeatureText({
    prompt: RENAME_PROMPT,
    image: imageDataUrl,
  });
  const title = cleanTitle(raw);
  if (!title) {
    throw new Error("The AI returned no title. Try again.");
  }
  return title;
};
