import { inlineImage } from "@/lib/inline-image";

export type GeminiImageModel =
  | "gemini-3.1-flash-image-preview"
  | "gemini-3-pro-image-preview"
  | "gemini-2.5-flash-image";

// Pricing as of mid-2025 (Vertex AI / Gemini API). Per-image costs at ~1K resolution (1280×720).
// Source: cloud.google.com/vertex-ai/generative-ai/pricing
const INPUT_IMAGE_TOKENS = 560;

export const GEMINI_IMAGE_PRICING: Record<
  GeminiImageModel,
  { perImage: number; inputPerMToken: number }
> = {
  "gemini-2.5-flash-image": { perImage: 0.039, inputPerMToken: 0.3 },
  "gemini-3.1-flash-image-preview": { perImage: 0.067, inputPerMToken: 0.5 },
  "gemini-3-pro-image-preview": { perImage: 0.134, inputPerMToken: 2.0 },
};

export function estimateGenerationCost(
  model: GeminiImageModel,
  generationCount: number,
  promptTokens = 100,
  inputImageCount = 0
): number {
  const p = GEMINI_IMAGE_PRICING[model];
  const inputTokens = promptTokens + inputImageCount * INPUT_IMAGE_TOKENS;
  return (
    p.perImage * generationCount +
    ((inputTokens * generationCount) / 1_000_000) * p.inputPerMToken
  );
}

export const GEMINI_IMAGE_MODELS: { value: GeminiImageModel; label: string }[] =
  [
    {
      value: "gemini-3.1-flash-image-preview",
      label: "Gemini 3.1 Flash Image (Nano Banana 2)",
    },
    {
      value: "gemini-3-pro-image-preview",
      label: "Gemini 3 Pro Image (Nano Banana Pro)",
    },
    {
      value: "gemini-2.5-flash-image",
      label: "Gemini 2.5 Flash Image (Nano Banana)",
    },
  ];

export interface GenerateImageResult {
  imageBase64: string;
  mimeType: string;
}

export async function generateImageWithGemini(
  apiKey: string,
  model: GeminiImageModel,
  prompt: string,
  inputImages?: string[],
  inputMimeType = "image/png"
): Promise<GenerateImageResult> {
  // Through the AI SDK and Backstage's provider transport, like every other
  // provider call. Used by the Gemini pre-processing of background removal.
  const [{ createGoogleGenerativeAI }, { generateText }, { providerFetch }] =
    await Promise.all([
      import("@ai-sdk/google"),
      import("ai"),
      import("@/lib/ai-providers/provider-fetch"),
    ]);
  const google = createGoogleGenerativeAI({ apiKey, fetch: providerFetch });

  // A data URL says its own type (a WebP or JPEG must not be sent as PNG).
  const imageParts = (inputImages ?? []).map((img) => {
    const { data, mimeType } = inlineImage(img, inputMimeType);
    return { type: "image" as const, image: data, mediaType: mimeType };
  });

  const result = await generateText({
    model: google(model),
    messages: [
      {
        role: "user",
        content: [...imageParts, { type: "text" as const, text: prompt }],
      },
    ],
    providerOptions: { google: { responseModalities: ["TEXT", "IMAGE"] } },
  });

  const file = result.files.find((entry) =>
    entry.mediaType.startsWith("image/")
  );
  if (!file) {
    throw new Error("No image generated in response");
  }
  return { imageBase64: file.base64, mimeType: file.mediaType };
}

export function base64ToDataUrl(base64: string, mimeType: string): string {
  return `data:${mimeType};base64,${base64}`;
}
