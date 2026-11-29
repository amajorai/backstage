// The list of AI providers Backstage can talk to. One entry per provider:
// how it signs in, where its API lives, what it can do and how its model list
// is read. `sdk.ts` turns an entry into AI SDK models, `fetch-models.ts` reads
// its live model list, Settings > AI providers renders it.

export type ProviderAuthKind = "api-key" | "local" | "agent-cli";

export type ProviderCapability =
  | "text"
  | "vision"
  | "image"
  | "embeddings"
  | "tools";

/** How the live model list is read. "static" means the provider has no list endpoint. */
export type ModelListKind =
  | "openai"
  | "anthropic"
  | "google"
  | "openrouter"
  | "mistral"
  | "together"
  | "static";

/** Which AI SDK factory builds the provider. */
export type SdkKind =
  | "anthropic"
  | "openai"
  | "google"
  | "openrouter"
  | "xai"
  | "groq"
  | "mistral"
  | "deepseek"
  | "togetherai"
  | "fireworks"
  | "cerebras"
  | "perplexity"
  | "moonshotai"
  | "azure"
  | "bedrock"
  | "openai-compatible";

export interface ProviderModel {
  capabilities: ProviderCapability[];
  contextLength?: number;
  id: string;
  name: string;
}

/** A setting the provider needs besides its key (stored in AI settings, not secret). */
export interface ProviderEndpointField {
  help: string;
  id: "baseUrl" | "resourceName" | "region";
  label: string;
  placeholder: string;
}

export interface ProviderDefinition {
  /** Env var the provider's own CLI reads, for "Use my API key from Backstage". */
  agentEnvVar?: "ANTHROPIC_API_KEY" | "OPENAI_API_KEY";
  authKind: ProviderAuthKind;
  /** API root used for model lists (and by the SDK when it takes a base URL). */
  baseUrl: string;
  capabilities: ProviderCapability[];
  /** Short line under the name in settings. */
  description: string;
  docsUrl: string;
  /** Settings the user fills in besides the key (Azure resource, Bedrock region, own URL). */
  endpointField?: ProviderEndpointField;
  id: ProviderId;
  /** Where the user creates a key. */
  keyUrl?: string;
  modelList: ModelListKind;
  name: string;
  sdk: SdkKind;
  /** Shown when the live list cannot be read. May be out of date; Test reads the live list. */
  staticModels: ProviderModel[];
}

export const PROVIDER_IDS = [
  "anthropic",
  "openai",
  "google",
  "openrouter",
  "xai",
  "groq",
  "mistral",
  "deepseek",
  "togetherai",
  "fireworks",
  "cerebras",
  "perplexity",
  "moonshot",
  "nvidia",
  "azure",
  "bedrock",
  "custom",
  "ollama",
  "lmstudio",
] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

const TEXT_TOOLS: ProviderCapability[] = ["text", "tools"];
const TEXT_VISION_TOOLS: ProviderCapability[] = ["text", "vision", "tools"];

const model = (
  id: string,
  name: string,
  capabilities: ProviderCapability[] = TEXT_VISION_TOOLS
): ProviderModel => ({ id, name, capabilities });

export const PROVIDERS: readonly ProviderDefinition[] = [
  {
    id: "anthropic",
    name: "Anthropic",
    description: "Claude models with an Anthropic API key",
    authKind: "api-key",
    sdk: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    docsUrl: "https://docs.claude.com/en/api/overview",
    keyUrl: "https://console.anthropic.com/settings/keys",
    capabilities: TEXT_VISION_TOOLS,
    modelList: "anthropic",
    agentEnvVar: "ANTHROPIC_API_KEY",
    staticModels: [
      model("claude-sonnet-4-5", "Claude Sonnet 4.5"),
      model("claude-haiku-4-5", "Claude Haiku 4.5"),
      model("claude-opus-4-1", "Claude Opus 4.1"),
    ],
  },
  {
    id: "openai",
    name: "OpenAI",
    description: "GPT and image models with an OpenAI API key",
    authKind: "api-key",
    sdk: "openai",
    baseUrl: "https://api.openai.com/v1",
    docsUrl: "https://platform.openai.com/docs/overview",
    keyUrl: "https://platform.openai.com/api-keys",
    capabilities: ["text", "vision", "tools", "image", "embeddings"],
    modelList: "openai",
    agentEnvVar: "OPENAI_API_KEY",
    staticModels: [
      model("gpt-5", "GPT-5"),
      model("gpt-5-mini", "GPT-5 mini"),
      model("gpt-4.1-mini", "GPT-4.1 mini"),
      model("gpt-image-1", "GPT Image 1", ["image"]),
      model("text-embedding-3-small", "Text Embedding 3 Small", ["embeddings"]),
      model("text-embedding-3-large", "Text Embedding 3 Large", ["embeddings"]),
    ],
  },
  {
    id: "google",
    name: "Google Gemini",
    description: "Gemini text, image and embedding models",
    authKind: "api-key",
    sdk: "google",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    docsUrl: "https://ai.google.dev/gemini-api/docs",
    keyUrl: "https://aistudio.google.com/apikey",
    capabilities: ["text", "vision", "tools", "image", "embeddings"],
    modelList: "google",
    staticModels: [
      model("gemini-flash-lite-latest", "Gemini Flash Lite (latest)"),
      model("gemini-flash-latest", "Gemini Flash (latest)"),
      model("gemini-2.5-pro", "Gemini 2.5 Pro"),
      model(
        "gemini-3.1-flash-image-preview",
        "Gemini 3.1 Flash Image (Nano Banana 2)",
        ["image"]
      ),
      model(
        "gemini-3-pro-image-preview",
        "Gemini 3 Pro Image (Nano Banana Pro)",
        ["image"]
      ),
      model("gemini-2.5-flash-image", "Gemini 2.5 Flash Image (Nano Banana)", [
        "image",
      ]),
      model("text-embedding-004", "Text Embedding 004", ["embeddings"]),
      model("gemini-embedding-001", "Gemini Embedding 001", ["embeddings"]),
    ],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    description: "Hundreds of models from many labs with one key",
    authKind: "api-key",
    sdk: "openrouter",
    baseUrl: "https://openrouter.ai/api/v1",
    docsUrl: "https://openrouter.ai/docs/quickstart",
    keyUrl: "https://openrouter.ai/settings/keys",
    capabilities: ["text", "vision", "tools", "image"],
    modelList: "openrouter",
    staticModels: [
      model("openrouter/auto", "Auto router"),
      model("anthropic/claude-sonnet-4.5", "Claude Sonnet 4.5"),
      model("openai/gpt-5-mini", "GPT-5 mini"),
      model("google/gemini-2.5-flash-image", "Gemini 2.5 Flash Image", [
        "image",
      ]),
    ],
  },
  {
    id: "xai",
    name: "xAI",
    description: "Grok text and image models",
    authKind: "api-key",
    sdk: "xai",
    baseUrl: "https://api.x.ai/v1",
    docsUrl: "https://docs.x.ai/docs/overview",
    keyUrl: "https://console.x.ai",
    capabilities: ["text", "vision", "tools", "image"],
    modelList: "openai",
    staticModels: [
      model("grok-4", "Grok 4"),
      model("grok-3-mini", "Grok 3 mini", TEXT_TOOLS),
      model("grok-2-image", "Grok 2 Image", ["image"]),
    ],
  },
  {
    id: "groq",
    name: "Groq",
    description: "Fast open models on Groq hardware",
    authKind: "api-key",
    sdk: "groq",
    baseUrl: "https://api.groq.com/openai/v1",
    docsUrl: "https://console.groq.com/docs/overview",
    keyUrl: "https://console.groq.com/keys",
    capabilities: TEXT_VISION_TOOLS,
    modelList: "openai",
    staticModels: [
      model("llama-3.3-70b-versatile", "Llama 3.3 70B", TEXT_TOOLS),
      model("openai/gpt-oss-120b", "GPT-OSS 120B", TEXT_TOOLS),
    ],
  },
  {
    id: "mistral",
    name: "Mistral",
    description: "Mistral and Pixtral models",
    authKind: "api-key",
    sdk: "mistral",
    baseUrl: "https://api.mistral.ai/v1",
    docsUrl: "https://docs.mistral.ai",
    keyUrl: "https://console.mistral.ai/api-keys",
    capabilities: ["text", "vision", "tools", "embeddings"],
    modelList: "mistral",
    staticModels: [
      model("mistral-large-latest", "Mistral Large (latest)"),
      model("mistral-medium-latest", "Mistral Medium (latest)"),
      model("mistral-small-latest", "Mistral Small (latest)"),
      model("mistral-embed", "Mistral Embed", ["embeddings"]),
    ],
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    description: "DeepSeek chat and reasoning models",
    authKind: "api-key",
    sdk: "deepseek",
    baseUrl: "https://api.deepseek.com/v1",
    docsUrl: "https://api-docs.deepseek.com",
    keyUrl: "https://platform.deepseek.com/api_keys",
    capabilities: TEXT_TOOLS,
    modelList: "openai",
    staticModels: [
      model("deepseek-chat", "DeepSeek Chat", TEXT_TOOLS),
      model("deepseek-reasoner", "DeepSeek Reasoner", ["text"]),
    ],
  },
  {
    id: "togetherai",
    name: "Together AI",
    description: "Open models hosted by Together",
    authKind: "api-key",
    sdk: "togetherai",
    baseUrl: "https://api.together.xyz/v1",
    docsUrl: "https://docs.together.ai",
    keyUrl: "https://api.together.ai/settings/api-keys",
    capabilities: ["text", "vision", "tools", "image", "embeddings"],
    modelList: "together",
    staticModels: [
      model(
        "meta-llama/Llama-3.3-70B-Instruct-Turbo",
        "Llama 3.3 70B Turbo",
        TEXT_TOOLS
      ),
      model("black-forest-labs/FLUX.1-schnell", "FLUX.1 schnell", ["image"]),
    ],
  },
  {
    id: "fireworks",
    name: "Fireworks",
    description: "Open models hosted by Fireworks",
    authKind: "api-key",
    sdk: "fireworks",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    docsUrl: "https://docs.fireworks.ai",
    keyUrl: "https://fireworks.ai/account/api-keys",
    capabilities: ["text", "vision", "tools", "image", "embeddings"],
    modelList: "openai",
    staticModels: [
      model(
        "accounts/fireworks/models/llama-v3p3-70b-instruct",
        "Llama 3.3 70B",
        TEXT_TOOLS
      ),
    ],
  },
  {
    id: "cerebras",
    name: "Cerebras",
    description: "Very fast open models on Cerebras",
    authKind: "api-key",
    sdk: "cerebras",
    baseUrl: "https://api.cerebras.ai/v1",
    docsUrl: "https://inference-docs.cerebras.ai",
    keyUrl: "https://cloud.cerebras.ai",
    capabilities: TEXT_TOOLS,
    modelList: "openai",
    staticModels: [
      model("llama-3.3-70b", "Llama 3.3 70B", TEXT_TOOLS),
      model("gpt-oss-120b", "GPT-OSS 120B", TEXT_TOOLS),
    ],
  },
  {
    id: "perplexity",
    name: "Perplexity",
    description: "Sonar models with web search built in",
    authKind: "api-key",
    sdk: "perplexity",
    baseUrl: "https://api.perplexity.ai",
    docsUrl: "https://docs.perplexity.ai",
    keyUrl: "https://www.perplexity.ai/settings/api",
    capabilities: ["text", "vision"],
    modelList: "static",
    staticModels: [
      model("sonar", "Sonar", ["text", "vision"]),
      model("sonar-pro", "Sonar Pro", ["text", "vision"]),
      model("sonar-reasoning-pro", "Sonar Reasoning Pro", ["text", "vision"]),
    ],
  },
  {
    id: "moonshot",
    name: "Moonshot (Kimi)",
    description: "Kimi models from Moonshot AI",
    authKind: "api-key",
    sdk: "moonshotai",
    baseUrl: "https://api.moonshot.ai/v1",
    docsUrl: "https://platform.moonshot.ai/docs",
    keyUrl: "https://platform.moonshot.ai/console/api-keys",
    capabilities: TEXT_VISION_TOOLS,
    modelList: "openai",
    staticModels: [
      model("kimi-k2-0905-preview", "Kimi K2", TEXT_TOOLS),
      model("kimi-latest", "Kimi (latest)"),
    ],
  },
  {
    id: "nvidia",
    name: "NVIDIA NIM",
    description: "Models hosted on NVIDIA's API catalog",
    authKind: "api-key",
    sdk: "openai-compatible",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    docsUrl: "https://docs.api.nvidia.com/nim/reference/llm-apis",
    keyUrl: "https://build.nvidia.com/settings/api-keys",
    capabilities: TEXT_TOOLS,
    modelList: "openai",
    staticModels: [
      model("meta/llama-3.3-70b-instruct", "Llama 3.3 70B", TEXT_TOOLS),
      model("nvidia/llama-3.1-nemotron-ultra-253b-v1", "Nemotron Ultra", [
        "text",
      ]),
    ],
  },
  {
    id: "azure",
    name: "Azure OpenAI",
    description: "Your own OpenAI deployments on Azure",
    authKind: "api-key",
    sdk: "azure",
    baseUrl: "https://{resource}.openai.azure.com/openai",
    docsUrl: "https://learn.microsoft.com/azure/ai-foundry/openai/overview",
    keyUrl: "https://portal.azure.com",
    capabilities: ["text", "vision", "tools", "image", "embeddings"],
    modelList: "static",
    endpointField: {
      id: "resourceName",
      label: "Resource name",
      placeholder: "my-resource",
      help: "The part before .openai.azure.com. Model names are your deployment names.",
    },
    staticModels: [],
  },
  {
    id: "bedrock",
    name: "Amazon Bedrock",
    description: "Models on Amazon Bedrock with a Bedrock API key",
    authKind: "api-key",
    sdk: "bedrock",
    baseUrl: "https://bedrock-runtime.{region}.amazonaws.com",
    docsUrl:
      "https://docs.aws.amazon.com/bedrock/latest/userguide/api-keys.html",
    keyUrl: "https://console.aws.amazon.com/bedrock/home#/api-keys",
    capabilities: ["text", "vision", "tools", "embeddings"],
    modelList: "static",
    endpointField: {
      id: "region",
      label: "Region",
      placeholder: "us-east-1",
      help: "The AWS region your Bedrock API key belongs to.",
    },
    staticModels: [
      model(
        "us.anthropic.claude-sonnet-4-5-20250929-v1:0",
        "Claude Sonnet 4.5"
      ),
      model("us.amazon.nova-pro-v1:0", "Amazon Nova Pro"),
      model("amazon.titan-embed-text-v2:0", "Titan Text Embeddings V2", [
        "embeddings",
      ]),
    ],
  },
  {
    id: "custom",
    name: "Custom endpoint",
    description: "Any OpenAI compatible API (https only)",
    authKind: "api-key",
    sdk: "openai-compatible",
    baseUrl: "",
    docsUrl: "https://platform.openai.com/docs/api-reference/chat",
    capabilities: ["text", "vision", "tools", "embeddings"],
    modelList: "openai",
    endpointField: {
      id: "baseUrl",
      label: "Base URL",
      placeholder: "https://example.com/v1",
      help: "The URL that ends before /chat/completions. The key is optional.",
    },
    staticModels: [],
  },
  {
    id: "ollama",
    name: "Ollama",
    description: "Models running on this computer with Ollama",
    authKind: "local",
    sdk: "openai-compatible",
    baseUrl: "http://localhost:11434/v1",
    docsUrl: "https://docs.ollama.com/api/openai-compatibility",
    capabilities: ["text", "vision", "tools", "embeddings"],
    modelList: "openai",
    staticModels: [],
  },
  {
    id: "lmstudio",
    name: "LM Studio",
    description: "Models running on this computer with LM Studio",
    authKind: "local",
    sdk: "openai-compatible",
    baseUrl: "http://localhost:1234/v1",
    docsUrl: "https://lmstudio.ai/docs/app/api/endpoints/openai",
    capabilities: ["text", "vision", "tools", "embeddings"],
    modelList: "openai",
    staticModels: [],
  },
];

export const isProviderId = (value: string): value is ProviderId =>
  (PROVIDER_IDS as readonly string[]).includes(value);

export const getProvider = (id: string): ProviderDefinition | undefined =>
  PROVIDERS.find((provider) => provider.id === id);

export const providersWith = (
  capability: ProviderCapability
): ProviderDefinition[] =>
  PROVIDERS.filter((provider) => provider.capabilities.includes(capability));

/** Whether the provider needs a key before it can run (custom endpoints may run without one). */
export const needsKey = (provider: ProviderDefinition): boolean =>
  provider.authKind === "api-key" && provider.id !== "custom";

/**
 * The image models to offer for a provider on the image page: its known
 * image models, plus the routed model when it is not one of them.
 */
export const imageModelChoices = (
  providerId: string,
  routedModelId: string
): { label: string; value: string }[] => {
  const known = (getProvider(providerId)?.staticModels ?? [])
    .filter((entry) => entry.capabilities.includes("image"))
    .map((entry) => ({ value: entry.id, label: entry.name }));
  return known.some((entry) => entry.value === routedModelId)
    ? known
    : [{ value: routedModelId, label: routedModelId }, ...known];
};
