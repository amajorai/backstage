// Cloud embeddings for semantic search on the provider chosen in Settings >
// AI. The search index stores 768 numbers per vector (`vec0(embedding
// float[768])`), so only providers that can return exactly 768 are offered,
// and every vector is checked before it is stored.

import { embed, generateText } from "ai";
import { connectProvider, providerModels } from "./sdk";
import type { ProviderEndpoints, ProviderModelRef } from "./settings";

export const SEARCH_VECTOR_SIZE = 768;

/**
 * Providers whose embedding models can be asked for 768 numbers. Mistral
 * (1024) and Bedrock Titan (256, 512 or 1024) cannot, so they are not offered
 * for search until the index supports other sizes.
 */
export const SEARCH_EMBEDDING_PROVIDERS = [
  "google",
  "openai",
  "azure",
  "ollama",
  "lmstudio",
  "custom",
] as const;

const IMAGE_DESCRIPTION_PROMPT =
  "Describe this image for semantic search indexing. Include: main subject and people, objects and items, colors and visual style, mood and atmosphere, setting and background, any visible text or numbers, and notable visual characteristics. Be factual, specific, and comprehensive. 100-150 words.";

/** The Gemini model that captioned images for the Gemini fallback before providers existed. */
const GEMINI_CAPTION_MODEL = "gemini-flash-lite-latest";

/** Provider options that ask each SDK for 768 numbers. */
export const dimensionOptions = (
  providerId: string
): Record<string, Record<string, number>> => {
  switch (providerId) {
    case "google":
      return { google: { outputDimensionality: SEARCH_VECTOR_SIZE } };
    case "openai":
    case "azure":
      return {
        openai: { dimensions: SEARCH_VECTOR_SIZE },
        azure: { dimensions: SEARCH_VECTOR_SIZE },
      };
    default:
      // OpenAI compatible endpoints read the options under their provider name.
      return { [providerId]: { dimensions: SEARCH_VECTOR_SIZE } };
  }
};

export class EmbeddingSizeError extends Error {
  constructor(size: number) {
    super(
      `This embedding model returns ${size} numbers per item, but search needs ${SEARCH_VECTOR_SIZE}. Pick another model for search in Settings > AI.`
    );
    this.name = "EmbeddingSizeError";
  }
}

export const checkVectorSize = (vector: readonly number[]): number[] => {
  if (vector.length !== SEARCH_VECTOR_SIZE) {
    throw new EmbeddingSizeError(vector.length);
  }
  return [...vector];
};

export const embedTextWithProvider = async (
  ref: ProviderModelRef,
  endpoints: ProviderEndpoints,
  text: string
): Promise<number[]> => {
  const connection = await connectProvider(ref.providerId, endpoints);
  const models = await providerModels(connection);
  if (!models.embedding) {
    throw new Error(
      `${connection.provider.name} has no embedding models in Backstage.`
    );
  }
  const { embedding } = await embed({
    model: models.embedding(ref.modelId),
    value: text,
    providerOptions: dimensionOptions(ref.providerId),
  });
  return checkVectorSize(embedding);
};

/**
 * A text description of an image, which is then embedded. The Gemini route
 * keeps the caption model it always used; other providers caption with the
 * model chosen for text, passed in as `describe`.
 */
export const describeImageForSearch = async (
  ref: ProviderModelRef,
  endpoints: ProviderEndpoints,
  image: { base64: string; mediaType: string },
  describe: (prompt: string) => Promise<string>
): Promise<string> => {
  if (ref.providerId !== "google") {
    return (await describe(IMAGE_DESCRIPTION_PROMPT)).trim();
  }
  const connection = await connectProvider("google", endpoints);
  const models = await providerModels(connection);
  const result = await generateText({
    model: models.language(GEMINI_CAPTION_MODEL),
    messages: [
      {
        role: "user",
        content: [
          { type: "image", image: image.base64, mediaType: image.mediaType },
          { type: "text", text: IMAGE_DESCRIPTION_PROMPT },
        ],
      },
    ],
  });
  return result.text.trim();
};
