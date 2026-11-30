/**
 * Replaces an image's background with a solid color through Gemini, using the
 * model chosen for background removal in Settings. Returns the new image as
 * a data URL. Throws when no Gemini API key is set.
 */
export async function generateColorBackground(
  imageUrl: string,
  color: string,
  extraPrompt = ""
): Promise<string> {
  const { getGeminiApiKey } = await import("@/lib/gemini-store");
  const apiKey = await getGeminiApiKey();
  if (!apiKey) {
    throw new Error("Gemini API key not set. Add it in Settings → API Keys.");
  }
  const { generateImageWithGemini, base64ToDataUrl } = await import(
    "@/lib/gemini-image"
  );
  const { useAppSettingsStore } = await import(
    "@/stores/use-app-settings-store"
  );
  const model = useAppSettingsStore.getState()
    .bgRemovalGeminiModel as import("@/lib/gemini-image").GeminiImageModel;
  const extra = extraPrompt.trim();
  const prompt = `Replace the background of this image with a solid flat ${color} color. Keep the subject exactly as-is. Output the full image with the new solid color background.${extra ? ` Additional instructions: ${extra}` : ""}`;
  const result = await generateImageWithGemini(apiKey, model, prompt, [
    imageUrl,
  ]);
  return base64ToDataUrl(result.imageBase64, result.mimeType);
}
