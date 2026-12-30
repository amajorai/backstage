import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { toast } = await import("@yusufceng1z/ding-react");
const { setProviderKey } = await import("@/lib/ai-providers/keys");
const { setYoutubeApiKey } = await import("@/lib/youtube-store");
const { saveKey } = await import("@/components/onboarding/save-key");

const showError = toast.error;
const shown: { title: string; description?: unknown }[] = [];
toast.error = (title: string, options?: object) => {
  shown.push({ title, ...options });
  return "toast-1";
};

beforeEach(() => {
  fake.reset();
  shown.length = 0;
});

afterAll(() => {
  toast.error = showError;
});

describe("saving a key in the first setup", () => {
  test("a key that is not one says why instead of doing nothing", async () => {
    const saved = await saveKey("Google Gemini key", () =>
      setProviderKey("google", "two words")
    );
    expect(saved).toBe(false);
    expect(shown).toEqual([
      {
        title: "Could not save the Google Gemini key",
        description:
          "This does not look like an API key. A key has no spaces or line breaks.",
      },
    ]);
  });

  test("closed secure storage is told too", async () => {
    fake.commands.set("secure_storage_store", () => {
      throw new Error("keychain locked");
    });
    const saved = await saveKey("YouTube API key", () =>
      setYoutubeApiKey("abc")
    );
    expect(saved).toBe(false);
    expect(shown).toEqual([
      {
        title: "Could not save the YouTube API key",
        description: "keychain locked",
      },
    ]);
  });

  test("a saved key shows no error", async () => {
    fake.commands.set("secure_storage_store", () => null);
    const saved = await saveKey("YouTube API key", () =>
      setYoutubeApiKey("abc")
    );
    expect(saved).toBe(true);
    expect(shown).toEqual([]);
  });
});
