// Image generation and editing on the provider chosen for images in
// Settings > AI (Gemini image models, OpenAI, xAI, OpenRouter and the other
// providers with an image endpoint).

import { generateImage, generateText, type ModelMessage } from "ai";
import { loadAiSettings } from "@/stores/use-ai-settings-store";
import { parseDataUrl } from "./data-url";
import { resolveImageRoute } from "./routing";
import { connectProvider, imageStrategy, providerModels } from "./sdk";
import type { ProviderModelRef } from "./settings";
import { FeatureRouteError } from "./text";

export interface FeatureImageRequest {
  abortSignal?: AbortSignal;
  /** Images to edit or use as reference: data URLs or bare base64. */
  inputImages?: string[];
  /** Media type for bare base64 input images. */
  inputMimeType?: string;
  /** A model picked on the page itself; overrides the routed model. */
  model?: ProviderModelRef;
  prompt: string;
}

export interface FeatureImageResult {
  imageBase64: string;
  mimeType: string;
  providerId: string;
}

/** The provider and model images run on right now, after fallback. */
export const currentImageRoute = async (
  override?: ProviderModelRef
): Promise<ProviderModelRef> => {
  const { settings, isReady } = await loadAiSettings();
  const route = override
    ? { kind: "provider" as const, ...override }
    : settings.routing.images;
  const result = resolveImageRoute(route, { agentIds: [], ready: isReady });
  if (!result.ok) {
    throw new FeatureRouteError(result.reason);
  }
  return result.value;
};

export const generateFeatureImage = async (
  request: FeatureImageRequest
): Promise<FeatureImageResult> => {
  const route = await currentImageRoute(request.model);
  const { settings } = await loadAiSettings();
  const connection = await connectProvider(
    route.providerId,
    settings.endpoints
  );
  const models = await providerModels(connection);
  const inputs = (request.inputImages ?? []).map((image) =>
    parseDataUrl(image, request.inputMimeType ?? "image/png")
  );

  if (imageStrategy(route.providerId, route.modelId) === "language-files") {
    const message: ModelMessage = {
      role: "user",
      content: [
        ...inputs.map((image) => ({
          type: "image" as const,
          image: image.base64,
          mediaType: image.mediaType,
        })),
        { type: "text" as const, text: request.prompt },
      ],
    };
    const result = await generateText({
      model: models.language(route.modelId),
      messages: [message],
      providerOptions: {
        google: { responseModalities: ["TEXT", "IMAGE"] },
      },
      abortSignal: request.abortSignal,
    });
    const file = result.files.find((entry) =>
      entry.mediaType.startsWith("image/")
    );
    if (!file) {
      throw new Error("No image generated in response");
    }
    return {
      imageBase64: file.base64,
      mimeType: file.mediaType,
      providerId: route.providerId,
    };
  }

  if (!models.image) {
    throw new FeatureRouteError(
      `${connection.provider.name} cannot make images in Backstage. Pick another provider for images in Settings > AI.`
    );
  }
  const result = await generateImage({
    model: models.image(route.modelId),
    prompt:
      inputs.length > 0
        ? {
            text: request.prompt,
            images: inputs.map((image) => image.base64),
          }
        : request.prompt,
    abortSignal: request.abortSignal,
  });
  return {
    imageBase64: result.image.base64,
    mimeType: result.image.mediaType,
    providerId: route.providerId,
  };
};
