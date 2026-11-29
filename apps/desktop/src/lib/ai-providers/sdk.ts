// Builds AI SDK models for a catalog provider. Every provider gets the
// Security owned `providerFetch` as its `fetch`, so all provider traffic goes
// through Tauri's HTTP plugin and its host allow list. Keys come from
// `keys.ts` at the moment a model is built and are never stored here.

import type { EmbeddingModel, ImageModel, LanguageModel } from "ai";
import { getProvider, type ProviderDefinition, type SdkKind } from "./catalog";
import { getProviderKey } from "./keys";
import { providerFetch } from "./provider-fetch";
import type { ProviderEndpoints } from "./settings";

export interface ProviderModels {
  embedding?: (modelId: string) => EmbeddingModel;
  image?: (modelId: string) => ImageModel;
  language: (modelId: string) => LanguageModel;
}

export interface ProviderConnection {
  apiKey: string | null;
  baseUrl: string;
  provider: ProviderDefinition;
  /** Azure resource name or Bedrock region, when the provider needs one. */
  setting?: string;
}

const TRAILING_SLASHES = /\/+$/;

export class ProviderSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderSetupError";
  }
}

/** The API root for a provider, with the user's own endpoint details filled in. */
export const resolveBaseUrl = (
  provider: ProviderDefinition,
  endpoints: ProviderEndpoints
): string | null => {
  switch (provider.id) {
    case "custom":
      return endpoints.custom?.baseUrl.replace(TRAILING_SLASHES, "") ?? null;
    case "ollama":
    case "lmstudio":
      return (endpoints[provider.id]?.baseUrl ?? provider.baseUrl).replace(
        TRAILING_SLASHES,
        ""
      );
    case "azure": {
      const resource = endpoints.azure?.resourceName;
      return resource ? `https://${resource}.openai.azure.com/openai` : null;
    }
    case "bedrock": {
      const region = endpoints.bedrock?.region;
      return region ? `https://bedrock-runtime.${region}.amazonaws.com` : null;
    }
    default:
      return provider.baseUrl;
  }
};

/** Whether everything but the key is filled in. */
export const endpointReady = (
  provider: ProviderDefinition,
  endpoints: ProviderEndpoints
): boolean => resolveBaseUrl(provider, endpoints) !== null;

/** Reads the key and endpoint for a provider. Throws a user facing message when something is missing. */
export const connectProvider = async (
  providerId: string,
  endpoints: ProviderEndpoints
): Promise<ProviderConnection> => {
  const provider = getProvider(providerId);
  if (!provider) {
    throw new ProviderSetupError(`Unknown AI provider: ${providerId}`);
  }
  const baseUrl = resolveBaseUrl(provider, endpoints);
  if (!baseUrl) {
    throw new ProviderSetupError(
      `${provider.name} needs its ${provider.endpointField?.label.toLowerCase() ?? "endpoint"} in Settings > AI.`
    );
  }
  const apiKey =
    provider.authKind === "local" ? null : await getProviderKey(provider.id);
  if (provider.authKind === "api-key" && provider.id !== "custom" && !apiKey) {
    throw new ProviderSetupError(
      `Add a key for ${provider.name} in Settings > AI.`
    );
  }
  return {
    provider,
    baseUrl,
    apiKey,
    setting: endpoints.azure?.resourceName ?? endpoints.bedrock?.region,
  };
};

const key = (connection: ProviderConnection): string => connection.apiKey ?? "";

type Factory = (connection: ProviderConnection) => Promise<ProviderModels>;

const FACTORIES: Record<SdkKind, Factory> = {
  anthropic: async (connection) => {
    const { createAnthropic } = await import("@ai-sdk/anthropic");
    const provider = createAnthropic({
      apiKey: key(connection),
      fetch: providerFetch,
    });
    return { language: (id) => provider(id) };
  },
  openai: async (connection) => {
    const { createOpenAI } = await import("@ai-sdk/openai");
    const provider = createOpenAI({
      apiKey: key(connection),
      fetch: providerFetch,
    });
    return {
      language: (id) => provider(id),
      image: (id) => provider.image(id),
      embedding: (id) => provider.embeddingModel(id),
    };
  },
  google: async (connection) => {
    const { createGoogleGenerativeAI } = await import("@ai-sdk/google");
    const provider = createGoogleGenerativeAI({
      apiKey: key(connection),
      fetch: providerFetch,
    });
    return {
      language: (id) => provider(id),
      image: (id) => provider.image(id),
      embedding: (id) => provider.embeddingModel(id),
    };
  },
  openrouter: async (connection) => {
    const { createOpenRouter } = await import("@openrouter/ai-sdk-provider");
    const provider = createOpenRouter({
      apiKey: key(connection),
      fetch: providerFetch,
      appName: "Backstage",
    });
    return {
      language: (id) => provider.chat(id),
      image: (id) => provider.imageModel(id),
    };
  },
  xai: async (connection) => {
    const { createXai } = await import("@ai-sdk/xai");
    const provider = createXai({
      apiKey: key(connection),
      fetch: providerFetch,
    });
    return {
      language: (id) => provider(id),
      image: (id) => provider.image(id),
    };
  },
  groq: async (connection) => {
    const { createGroq } = await import("@ai-sdk/groq");
    const provider = createGroq({
      apiKey: key(connection),
      fetch: providerFetch,
    });
    return { language: (id) => provider(id) };
  },
  mistral: async (connection) => {
    const { createMistral } = await import("@ai-sdk/mistral");
    const provider = createMistral({
      apiKey: key(connection),
      fetch: providerFetch,
    });
    return {
      language: (id) => provider(id),
      embedding: (id) => provider.embeddingModel(id),
    };
  },
  deepseek: async (connection) => {
    const { createDeepSeek } = await import("@ai-sdk/deepseek");
    const provider = createDeepSeek({
      apiKey: key(connection),
      fetch: providerFetch,
    });
    return { language: (id) => provider(id) };
  },
  togetherai: async (connection) => {
    const { createTogetherAI } = await import("@ai-sdk/togetherai");
    const provider = createTogetherAI({
      apiKey: key(connection),
      fetch: providerFetch,
    });
    return {
      language: (id) => provider(id),
      image: (id) => provider.image(id),
      embedding: (id) => provider.embeddingModel(id),
    };
  },
  fireworks: async (connection) => {
    const { createFireworks } = await import("@ai-sdk/fireworks");
    const provider = createFireworks({
      apiKey: key(connection),
      fetch: providerFetch,
    });
    return {
      language: (id) => provider(id),
      image: (id) => provider.image(id),
      embedding: (id) => provider.embeddingModel(id),
    };
  },
  cerebras: async (connection) => {
    const { createCerebras } = await import("@ai-sdk/cerebras");
    const provider = createCerebras({
      apiKey: key(connection),
      fetch: providerFetch,
    });
    return { language: (id) => provider(id) };
  },
  perplexity: async (connection) => {
    const { createPerplexity } = await import("@ai-sdk/perplexity");
    const provider = createPerplexity({
      apiKey: key(connection),
      fetch: providerFetch,
    });
    return { language: (id) => provider(id) };
  },
  moonshotai: async (connection) => {
    const { createMoonshotAI } = await import("@ai-sdk/moonshotai");
    const provider = createMoonshotAI({
      apiKey: key(connection),
      fetch: providerFetch,
    });
    return { language: (id) => provider(id) };
  },
  azure: async (connection) => {
    const { createAzure } = await import("@ai-sdk/azure");
    const provider = createAzure({
      resourceName: connection.setting,
      apiKey: key(connection),
      fetch: providerFetch,
    });
    return {
      language: (id) => provider(id),
      image: (id) => provider.image(id),
      embedding: (id) => provider.embeddingModel(id),
    };
  },
  bedrock: async (connection) => {
    const { createAmazonBedrock } = await import("@ai-sdk/amazon-bedrock");
    const provider = createAmazonBedrock({
      region: connection.setting,
      apiKey: key(connection),
      fetch: providerFetch,
    });
    return {
      language: (id) => provider(id),
      embedding: (id) => provider.embeddingModel(id),
    };
  },
  "openai-compatible": async (connection) => {
    const { createOpenAICompatible } = await import(
      "@ai-sdk/openai-compatible"
    );
    const provider = createOpenAICompatible({
      name: connection.provider.id,
      baseURL: connection.baseUrl,
      apiKey: connection.apiKey ?? undefined,
      fetch: providerFetch,
      includeUsage: true,
    });
    return {
      language: (id) => provider.chatModel(id),
      image: (id) => provider.imageModel(id),
      embedding: (id) => provider.embeddingModel(id),
    };
  },
};

/** The AI SDK models of one connected provider. */
export const providerModels = (
  connection: ProviderConnection
): Promise<ProviderModels> => FACTORIES[connection.provider.sdk](connection);

/**
 * How a provider makes images. Gemini image models answer a normal chat call
 * with image files; Imagen and the other providers have an image endpoint.
 */
export const imageStrategy = (
  providerId: string,
  modelId: string
): "language-files" | "image-model" => {
  if (providerId === "google" && !modelId.startsWith("imagen")) {
    return "language-files";
  }
  return "image-model";
};
