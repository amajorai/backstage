import { afterEach, describe, expect, test } from "bun:test";
import {
  base64ToDataUrl,
  estimateGenerationCost,
  GEMINI_IMAGE_MODELS,
  GEMINI_IMAGE_PRICING,
  generateImageWithGemini,
} from "@/lib/gemini-image";
import { inlineImage } from "@/lib/inline-image";
import { installFakeGemini } from "@/test-support/fake-gemini";

const gemini = await installFakeGemini();

afterEach(() => {
  gemini.reset();
});

type Parts = { parts: Record<string, unknown>[] }[];
const sentParts = (index = 0) =>
  (gemini.requests[index]?.body.contents as Parts)[0]?.parts;

describe("pricing", () => {
  test("every model in the picker has a price", () => {
    for (const { value } of GEMINI_IMAGE_MODELS) {
      expect(GEMINI_IMAGE_PRICING[value]).toBeDefined();
    }
  });

  test("cost is per image plus input tokens", () => {
    // 3 images at 0.039, each with 100 prompt tokens and 2 x 560 image tokens.
    expect(
      estimateGenerationCost("gemini-2.5-flash-image", 3, 100, 2)
    ).toBeCloseTo(3 * 0.039 + ((1220 * 3) / 1_000_000) * 0.3, 10);
    expect(estimateGenerationCost("gemini-3-pro-image-preview", 0)).toBe(0);
  });
});

describe("inlineImage", () => {
  test("a data URL gives its own type (regression)", () => {
    expect(inlineImage("data:image/webp;base64,AAAA", "image/png")).toEqual({
      mimeType: "image/webp",
      data: "AAAA",
    });
    expect(inlineImage("data:image/jpeg;base64,BB==", "image/png")).toEqual({
      mimeType: "image/jpeg",
      data: "BB==",
    });
  });

  test("bare base64 or a data URL without a type uses the fallback", () => {
    expect(inlineImage("CCCC", "image/png")).toEqual({
      mimeType: "image/png",
      data: "CCCC",
    });
    expect(inlineImage("data:;base64,DD", "image/gif")).toEqual({
      mimeType: "image/gif",
      data: "DD",
    });
  });
});

describe("generateImageWithGemini", () => {
  test("sends the images then the prompt and returns the image part", async () => {
    gemini.generate = () => [
      { text: "Here you go" },
      { inlineData: { data: "OUT", mimeType: "image/jpeg" } },
    ];

    const result = await generateImageWithGemini(
      "key",
      "gemini-2.5-flash-image",
      "Make it blue",
      ["data:image/webp;base64,IN1", "IN2"]
    );

    expect(result).toEqual({ imageBase64: "OUT", mimeType: "image/jpeg" });
    expect(gemini.requests[0]?.model).toBe("gemini-2.5-flash-image");
    expect(sentParts()).toEqual([
      { inlineData: { mimeType: "image/webp", data: "IN1" } },
      { inlineData: { mimeType: "image/png", data: "IN2" } },
      { text: "Make it blue" },
    ]);
    expect(
      (gemini.requests[0]?.body.generationConfig as Record<string, unknown>)
        ?.responseModalities
    ).toEqual(["TEXT", "IMAGE"]);
  });

  test("no input images sends only the prompt", async () => {
    gemini.generate = () => [
      { inlineData: { data: "OUT", mimeType: "image/png" } },
    ];
    await generateImageWithGemini("key", "gemini-2.5-flash-image", "A cat");
    expect(sentParts()).toEqual([{ text: "A cat" }]);
  });

  test("an answer with only text throws", async () => {
    gemini.generate = () => [{ text: "I cannot draw that" }];
    await expect(
      generateImageWithGemini("key", "gemini-2.5-flash-image", "x")
    ).rejects.toThrow("No image generated in response");
  });

  test("an API failure rejects", async () => {
    gemini.failWith = 400;
    await expect(
      generateImageWithGemini("key", "gemini-2.5-flash-image", "x")
    ).rejects.toThrow();
  });

  test("base64ToDataUrl", () => {
    expect(base64ToDataUrl("AAAA", "image/png")).toBe(
      "data:image/png;base64,AAAA"
    );
  });
});
