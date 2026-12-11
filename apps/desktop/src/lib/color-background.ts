/**
 * Edits an image with Gemini as `prompt` asks, using the model chosen for
 * background removal in Settings. Returns the new image as a data URL. Throws
 * when no Gemini API key is set. Quick AI Edit and Add Color Background in the
 * image editor run on it too.
 */
export async function editImageWithGemini(
  imageUrl: string,
  prompt: string
): Promise<string> {
  const { GEMINI_KEY_MISSING, getGeminiApiKey } = await import(
    "@/lib/gemini-store"
  );
  const apiKey = await getGeminiApiKey();
  if (!apiKey) {
    throw new Error(GEMINI_KEY_MISSING);
  }
  const { generateImageWithGemini, base64ToDataUrl } = await import(
    "@/lib/gemini-image"
  );
  const { useAppSettingsStore } = await import(
    "@/stores/use-app-settings-store"
  );
  const model = useAppSettingsStore.getState()
    .bgRemovalGeminiModel as import("@/lib/gemini-image").GeminiImageModel;
  const result = await generateImageWithGemini(apiKey, model, prompt, [
    imageUrl,
  ]);
  return base64ToDataUrl(result.imageBase64, result.mimeType);
}

/**
 * Replaces an image's background with a solid color through Gemini. Returns
 * the new image as a data URL. Throws when no Gemini API key is set.
 */
export function generateColorBackground(
  imageUrl: string,
  color: string,
  extraPrompt = ""
): Promise<string> {
  const extra = extraPrompt.trim();
  const prompt = `Replace the background of this image with a solid flat ${color} color. Keep the subject exactly as-is. Output the full image with the new solid color background.${extra ? ` Additional instructions: ${extra}` : ""}`;
  return editImageWithGemini(imageUrl, prompt);
}
