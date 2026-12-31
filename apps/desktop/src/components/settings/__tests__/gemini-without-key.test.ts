import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";

// The toast library adds its CSS when it loads if a document exists, so it
// loads before the browser fakes.
await import("@yusufceng1z/ding-react");
const browser = installFakeBrowser();
const fake = await installFakeTauri();
const { useAppSettingsStore } = await import("@/stores/use-app-settings-store");
const { useAiSettingsStore } = await import("@/stores/use-ai-settings-store");
const { turnOffGeminiWithoutKey } = await import(
  "@/components/settings/turn-off-gemini"
);

const blank = {
  app: useAppSettingsStore.getState(),
  ai: useAiSettingsStore.getState(),
};

const geminiIsOn = () => useAppSettingsStore.getState().bgRemovalGeminiEnabled;

beforeEach(async () => {
  fake.serveSecureStorage();
  await useAppSettingsStore.getState().setBgRemovalGeminiEnabled(true);
});

afterEach(() => {
  useAppSettingsStore.setState(blank.app, true);
  useAiSettingsStore.setState(blank.ai, true);
  fake.reset();
  browser.reset();
});

describe("Gemini background removal when Settings > AI opens", () => {
  test("stays on when the saved keys cannot be read", async () => {
    fake.commands.set("secure_storage_exists", () => {
      throw new Error("Secure storage not initialized");
    });
    await useAiSettingsStore.getState().load();
    await turnOffGeminiWithoutKey();
    expect(geminiIsOn()).toBe(true);
    // An unread key is still not a key to run on
    expect(useAiSettingsStore.getState().isReady("google")).toBe(false);
  });

  test("stays on while the keys are still being read", async () => {
    await turnOffGeminiWithoutKey();
    expect(geminiIsOn()).toBe(true);
  });

  test("goes off when no Google key is saved", async () => {
    await useAiSettingsStore.getState().load();
    await turnOffGeminiWithoutKey();
    expect(geminiIsOn()).toBe(false);
  });

  test("stays on with a saved Google key", async () => {
    fake.secureStorage.set("gemini_api_key", "test");
    await useAiSettingsStore.getState().load();
    await turnOffGeminiWithoutKey();
    expect(geminiIsOn()).toBe(true);
  });
});
