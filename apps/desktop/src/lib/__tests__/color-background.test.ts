import { afterEach, describe, expect, test } from "bun:test";
import { installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeGemini } from "@/test-support/fake-gemini";
import { installFakeTauri } from "@/test-support/fake-tauri";

installFakeBrowser();
const fake = await installFakeTauri();
const gemini = await installFakeGemini();
const { useAppSettingsStore } = await import("@/stores/use-app-settings-store");
const { generateColorBackground } = await import("@/lib/color-background");

const initial = useAppSettingsStore.getState();

afterEach(() => {
  useAppSettingsStore.setState(initial, true);
  fake.reset();
  gemini.reset();
});

const withKey = () => {
  fake.serveSecureStorage();
  fake.secureStorage.set("gemini_api_key", "key");
};

const promptSent = () => {
  const parts = (
    gemini.requests[0]?.body.contents as { parts: { text?: string }[] }[]
  )[0]?.parts;
  return parts?.at(-1)?.text ?? "";
};

describe("generateColorBackground", () => {
  test("asks the background removal model and returns a data URL", async () => {
    withKey();
    useAppSettingsStore.setState({
      bgRemovalGeminiModel: "gemini-3-pro-image-preview",
    });
    gemini.generate = () => [
      { inlineData: { data: "NEW", mimeType: "image/png" } },
    ];

    const result = await generateColorBackground(
      "data:image/webp;base64,OLD",
      "#ff0000",
      "  keep the shadow  "
    );

    expect(result).toBe("data:image/png;base64,NEW");
    expect(gemini.requests[0]?.model).toBe("gemini-3-pro-image-preview");
    expect(promptSent()).toStartWith(
      "Replace the background of this image with a solid flat #ff0000 color."
    );
    expect(promptSent()).toEndWith(" Additional instructions: keep the shadow");
  });

  test("blank extra instructions add nothing", async () => {
    withKey();
    // Valid base64: the AI SDK decodes the image it is handed.
    gemini.generate = () => [
      { inlineData: { data: "TkVX", mimeType: "image/png" } },
    ];
    await generateColorBackground("data:image/png;base64,QUJD", "blue", "   ");
    expect(promptSent()).not.toContain("Additional instructions");
  });

  test("without a Gemini key it throws before any request", async () => {
    fake.serveSecureStorage();
    await expect(
      generateColorBackground("data:image/png;base64,A", "blue")
    ).rejects.toThrow("Gemini API key not set");
    expect(gemini.requests).toEqual([]);
  });
});
