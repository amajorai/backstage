import { useAiSettingsStore } from "@/stores/use-ai-settings-store";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

/**
 * Gemini background removal needs the Google key, so it goes off when none is
 * saved. A key that could not be read may still be there: it stays on then.
 */
export async function turnOffGeminiWithoutKey(): Promise<void> {
  if (useAiSettingsStore.getState().keyed.google !== false) {
    return;
  }
  const { bgRemovalGeminiEnabled, setBgRemovalGeminiEnabled } =
    useAppSettingsStore.getState();
  if (bgRemovalGeminiEnabled) {
    await setBgRemovalGeminiEnabled(false);
  }
}
