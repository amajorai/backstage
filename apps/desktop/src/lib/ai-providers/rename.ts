import { generateFeatureText } from "./text";

const QUOTE_TRIM_REGEX = /^["'“”]+|["'“”]+$/g;
const MAX_TITLE_LENGTH = 60;

export const RENAME_PROMPT =
  "Generate a concise, descriptive title for this YouTube thumbnail image. Return ONLY the title text, nothing else. Max 60 characters.";

/** Cleans a model's answer into a title: first line, no quotes, at most 60 characters. */
export const cleanTitle = (raw: string): string => {
  const firstLine =
    raw
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";
  return firstLine
    .replace(QUOTE_TRIM_REGEX, "")
    .trim()
    .slice(0, MAX_TITLE_LENGTH)
    .trim();
};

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
