import { describe, expect, test } from "bun:test";
import {
  inferCapabilities,
  modelsWith,
  nextPageCursor,
  parseAnthropicModels,
  parseGoogleModels,
  parseMistralModels,
  parseModelList,
  parseOpenAIModels,
  parseOpenRouterModels,
} from "../model-lists";

// Shapes recorded from each provider's documented "list models" answer,
// trimmed to the fields Backstage reads plus a few it must ignore.

const OPENAI_FIXTURE = {
  object: "list",
  data: [
    { id: "gpt-4.1-mini", object: "model", created: 1, owned_by: "system" },
    { id: "gpt-image-1", object: "model", created: 2, owned_by: "system" },
    { id: "text-embedding-3-small", object: "model", owned_by: "system" },
    { id: "whisper-1", object: "model", owned_by: "openai-internal" },
    { id: "tts-1-hd", object: "model", owned_by: "system" },
    { id: "omni-moderation-latest", object: "model", owned_by: "system" },
    { id: "gpt-4o-realtime-preview", object: "model", owned_by: "system" },
    { id: "gpt-4.1-mini", object: "model", created: 3, owned_by: "system" },
    { object: "model" },
    "not a model",
  ],
};

const TOGETHER_FIXTURE = [
  {
    id: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
    display_name: "Llama 3.3 70B Instruct Turbo",
    type: "chat",
    context_length: 131_072,
  },
  {
    id: "black-forest-labs/FLUX.1-schnell",
    display_name: "FLUX.1 [schnell]",
    type: "image",
  },
  { id: "BAAI/bge-large-en-v1.5", type: "embedding" },
  { id: "cartesia/sonic", type: "audio" },
  { id: "Salesforce/Llama-Rank-V1", type: "rerank" },
];

const ANTHROPIC_PAGE_1 = {
  data: [
    {
      type: "model",
      id: "claude-sonnet-4-5",
      display_name: "Claude Sonnet 4.5",
      created_at: "2025-09-29T00:00:00Z",
    },
  ],
  has_more: true,
  first_id: "claude-sonnet-4-5",
  last_id: "claude-sonnet-4-5",
};

const ANTHROPIC_PAGE_2 = {
  data: [
    { type: "model", id: "claude-haiku-4-5", display_name: "Claude Haiku 4.5" },
  ],
  has_more: false,
  first_id: "claude-haiku-4-5",
  last_id: "claude-haiku-4-5",
};

const GOOGLE_FIXTURE = {
  models: [
    {
      name: "models/gemini-flash-lite-latest",
      displayName: "Gemini Flash-Lite Latest",
      inputTokenLimit: 1_048_576,
      supportedGenerationMethods: ["generateContent", "countTokens"],
    },
    {
      name: "models/gemini-2.5-flash-image",
      displayName: "Nano Banana",
      supportedGenerationMethods: ["generateContent"],
    },
    {
      name: "models/text-embedding-004",
      displayName: "Text Embedding 004",
      supportedGenerationMethods: ["embedContent"],
    },
    {
      name: "models/imagen-4.0-generate-001",
      displayName: "Imagen 4",
      supportedGenerationMethods: ["predict"],
    },
    {
      name: "models/aqa",
      displayName: "Model that performs Attributed Question Answering.",
      supportedGenerationMethods: ["generateAnswer"],
    },
    {
      name: "models/gemini-2.5-flash-preview-tts",
      supportedGenerationMethods: ["generateContent"],
    },
  ],
  nextPageToken: "page-2",
};

const OPENROUTER_FIXTURE = {
  data: [
    {
      id: "anthropic/claude-sonnet-4.5",
      name: "Anthropic: Claude Sonnet 4.5",
      context_length: 1_000_000,
      architecture: {
        input_modalities: ["text", "image", "file"],
        output_modalities: ["text"],
      },
      supported_parameters: ["tools", "tool_choice", "max_tokens"],
    },
    {
      id: "google/gemini-2.5-flash-image",
      name: "Google: Gemini 2.5 Flash Image",
      architecture: {
        input_modalities: ["image", "text"],
        output_modalities: ["image", "text"],
      },
      supported_parameters: ["max_tokens"],
    },
    {
      id: "meta-llama/llama-3.3-8b-instruct:free",
      name: "Meta: Llama 3.3 8B Instruct (free)",
      architecture: { input_modalities: ["text"], output_modalities: ["text"] },
      supported_parameters: [],
    },
    {
      id: "openai/sora-2",
      name: "Video",
      architecture: {
        input_modalities: ["text"],
        output_modalities: ["video"],
      },
    },
  ],
};

const MISTRAL_FIXTURE = {
  object: "list",
  data: [
    {
      id: "mistral-large-latest",
      name: "mistral-large-2411",
      max_context_length: 131_072,
      capabilities: {
        completion_chat: true,
        function_calling: true,
        vision: false,
      },
    },
    {
      id: "pixtral-large-latest",
      capabilities: {
        completion_chat: true,
        function_calling: true,
        vision: true,
      },
    },
    { id: "mistral-embed", capabilities: { completion_chat: false } },
    {
      id: "mistral-ocr-latest",
      capabilities: { completion_chat: false, ocr: true },
    },
    { id: "mistral-moderation-latest", capabilities: {} },
  ],
};

const byId = (models: { id: string }[]) => models.map((entry) => entry.id);

describe("model list parsing", () => {
  test("OpenAI style lists keep chat, image and embedding models and drop audio and moderation", () => {
    const models = parseOpenAIModels(OPENAI_FIXTURE);
    expect(byId(models)).toEqual([
      "gpt-4.1-mini",
      "gpt-image-1",
      "text-embedding-3-small",
    ]);
    expect(models.find((m) => m.id === "gpt-image-1")?.capabilities).toEqual([
      "image",
    ]);
    expect(
      models.find((m) => m.id === "text-embedding-3-small")?.capabilities
    ).toEqual(["embeddings"]);
    expect(models.find((m) => m.id === "gpt-4.1-mini")?.capabilities).toEqual([
      "text",
      "tools",
      "vision",
    ]);
  });

  test("Together's bare array uses the type of each model", () => {
    const models = parseModelList("together", TOGETHER_FIXTURE);
    expect(byId(models)).toEqual([
      "BAAI/bge-large-en-v1.5",
      "black-forest-labs/FLUX.1-schnell",
      "meta-llama/Llama-3.3-70B-Instruct-Turbo",
    ]);
    const llama = models.find((m) => m.id.startsWith("meta-llama"));
    expect(llama?.name).toBe("Llama 3.3 70B Instruct Turbo");
    expect(llama?.contextLength).toBe(131_072);
    expect(
      models.find((m) => m.id.startsWith("black-forest"))?.capabilities
    ).toEqual(["image"]);
  });

  test("Anthropic pages are read by last_id while has_more is true", () => {
    expect(parseAnthropicModels(ANTHROPIC_PAGE_1)).toEqual([
      {
        id: "claude-sonnet-4-5",
        name: "Claude Sonnet 4.5",
        capabilities: ["text", "vision", "tools"],
      },
    ]);
    expect(nextPageCursor("anthropic", ANTHROPIC_PAGE_1)).toBe(
      "claude-sonnet-4-5"
    );
    expect(nextPageCursor("anthropic", ANTHROPIC_PAGE_2)).toBeUndefined();
  });

  test("Gemini drops the models/ prefix and sorts by generation method", () => {
    const models = parseGoogleModels(GOOGLE_FIXTURE);
    const capabilities = Object.fromEntries(
      models.map((m) => [m.id, m.capabilities])
    );
    expect(capabilities).toEqual({
      "gemini-flash-lite-latest": ["text", "vision", "tools"],
      "gemini-2.5-flash-image": ["image"],
      "text-embedding-004": ["embeddings"],
      "imagen-4.0-generate-001": ["image"],
    });
    expect(
      models.find((m) => m.id === "gemini-flash-lite-latest")?.contextLength
    ).toBe(1_048_576);
    expect(nextPageCursor("google", GOOGLE_FIXTURE)).toBe("page-2");
  });

  test("OpenRouter capabilities come from modalities and supported parameters", () => {
    const models = parseOpenRouterModels(OPENROUTER_FIXTURE);
    const capabilities = Object.fromEntries(
      models.map((m) => [m.id, m.capabilities])
    );
    expect(capabilities).toEqual({
      "anthropic/claude-sonnet-4.5": ["text", "vision", "tools"],
      "google/gemini-2.5-flash-image": ["image", "text", "vision"],
      "meta-llama/llama-3.3-8b-instruct:free": ["text"],
    });
  });

  test("Mistral reads its capability flags and drops models that cannot chat", () => {
    const models = parseMistralModels(MISTRAL_FIXTURE);
    const capabilities = Object.fromEntries(
      models.map((m) => [m.id, m.capabilities])
    );
    expect(capabilities).toEqual({
      "mistral-large-latest": ["text", "tools"],
      "pixtral-large-latest": ["text", "tools", "vision"],
      "mistral-embed": ["embeddings"],
    });
    expect(
      models.find((m) => m.id === "mistral-large-latest")?.contextLength
    ).toBe(131_072);
  });

  test("unexpected answers give an empty list instead of throwing", () => {
    for (const kind of [
      "openai",
      "anthropic",
      "google",
      "openrouter",
      "mistral",
      "together",
      "static",
    ] as const) {
      for (const json of [null, undefined, "", 42, {}, { data: "x" }, []]) {
        expect(parseModelList(kind, json)).toEqual([]);
      }
    }
    expect(nextPageCursor("anthropic", { has_more: true })).toBeUndefined();
    expect(nextPageCursor("openai", { has_more: true, last_id: "x" })).toBe(
      undefined
    );
  });

  test("inferCapabilities and modelsWith agree for the common ids", () => {
    expect(inferCapabilities("dall-e-3")).toEqual(["image"]);
    expect(inferCapabilities("grok-2-image-1212")).toEqual(["image"]);
    expect(inferCapabilities("nomic-embed-text")).toEqual(["embeddings"]);
    expect(inferCapabilities("llama3.2")).toEqual(["text", "tools"]);
    expect(inferCapabilities("qwen2.5-vl")).toEqual([
      "text",
      "tools",
      "vision",
    ]);
    const models = parseOpenAIModels(OPENAI_FIXTURE);
    expect(byId(modelsWith(models, "embeddings"))).toEqual([
      "text-embedding-3-small",
    ]);
    expect(byId(modelsWith(models, "tools"))).toEqual(["gpt-4.1-mini"]);
  });
});
