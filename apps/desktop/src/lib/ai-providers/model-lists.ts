// Turns each provider's "list models" answer into `ProviderModel[]`. Pure
// functions: `fetch-models.ts` does the network part, the tests feed recorded
// answers. Unknown shapes give an empty list, never a throw.

import type {
  ModelListKind,
  ProviderCapability,
  ProviderModel,
} from "./catalog";

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const asString = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

const asNumber = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const asStringList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

const IMAGE_MODEL_PATTERN =
  /(gpt-image|dall-e|grok-\d+(\.\d+)?-image|grok-imagine-image|imagen|flux|stable-diffusion|sdxl|-image(-preview)?$|nano-banana)/i;
const EMBEDDING_MODEL_PATTERN = /(embed|embedding)/i;
const VISION_MODEL_PATTERN =
  /(gpt-4o|gpt-4\.1|gpt-5|gpt-6|o3|o4|claude|gemini|grok-4|grok-.*vision|pixtral|llava|vision|-vl|qwen.*vl|llama-4|kimi|mistral-(medium|large|small)|gemma-3)/i;
/** Models that only do audio, speech, moderation or search ranking. Never offered. */
const SKIPPED_MODEL_PATTERN =
  /(whisper|tts|transcribe|audio|realtime|moderation|rerank|guard|davinci|babbage|computer-use|sora|veo)/i;

/** Best guess of what a model can do from its id, for lists that do not say. */
export const inferCapabilities = (id: string): ProviderCapability[] => {
  if (IMAGE_MODEL_PATTERN.test(id)) {
    return ["image"];
  }
  if (EMBEDDING_MODEL_PATTERN.test(id)) {
    return ["embeddings"];
  }
  const capabilities: ProviderCapability[] = ["text", "tools"];
  if (VISION_MODEL_PATTERN.test(id)) {
    capabilities.push("vision");
  }
  return capabilities;
};

const byName = (a: ProviderModel, b: ProviderModel): number =>
  a.name.localeCompare(b.name, "en");

const dedupe = (models: ProviderModel[]): ProviderModel[] => {
  const seen = new Set<string>();
  const out: ProviderModel[] = [];
  for (const entry of models) {
    if (!seen.has(entry.id)) {
      seen.add(entry.id);
      out.push(entry);
    }
  }
  return out.sort(byName);
};

const togetherCapabilities = (
  id: string,
  type: string | undefined
): ProviderCapability[] | null => {
  switch (type) {
    case "chat":
    case "language":
    case "code":
      return inferCapabilities(id).includes("vision")
        ? ["text", "tools", "vision"]
        : ["text", "tools"];
    case "image":
      return ["image"];
    case "embedding":
      return ["embeddings"];
    case undefined:
      return inferCapabilities(id);
    default:
      return null;
  }
};

/**
 * OpenAI style `{ data: [{ id }] }` (OpenAI, xAI, Groq, DeepSeek, Fireworks,
 * Cerebras, Moonshot, NVIDIA, Ollama, LM Studio, custom endpoints). Together
 * answers with a bare array and a `type` per model, handled here too.
 */
export const parseOpenAIModels = (json: unknown): ProviderModel[] => {
  let rows: unknown[] = [];
  if (Array.isArray(json)) {
    rows = json;
  } else if (isObject(json) && Array.isArray(json.data)) {
    rows = json.data;
  }
  const models: ProviderModel[] = [];
  for (const row of rows) {
    if (!isObject(row)) {
      continue;
    }
    const id = asString(row.id);
    if (!id || SKIPPED_MODEL_PATTERN.test(id)) {
      continue;
    }
    const capabilities = togetherCapabilities(id, asString(row.type));
    if (!capabilities) {
      continue;
    }
    models.push({
      id,
      name: asString(row.display_name) ?? asString(row.name) ?? id,
      capabilities,
      contextLength:
        asNumber(row.context_length) ?? asNumber(row.context_window),
    });
  }
  return dedupe(models);
};

/** Anthropic `GET /v1/models`: `{ data: [{ id, display_name, type: "model" }] }`. */
export const parseAnthropicModels = (json: unknown): ProviderModel[] => {
  if (!(isObject(json) && Array.isArray(json.data))) {
    return [];
  }
  const models: ProviderModel[] = [];
  for (const row of json.data) {
    if (!isObject(row)) {
      continue;
    }
    const id = asString(row.id);
    if (!id) {
      continue;
    }
    models.push({
      id,
      name: asString(row.display_name) ?? id,
      capabilities: ["text", "vision", "tools"],
    });
  }
  return dedupe(models);
};

/** Parses each row with `parseRow`, drops the ones it rejects, sorts and dedupes. */
const parseRows = (
  rows: unknown,
  parseRow: (row: Json) => ProviderModel | null
): ProviderModel[] => {
  if (!Array.isArray(rows)) {
    return [];
  }
  const models: ProviderModel[] = [];
  for (const row of rows) {
    const parsed = isObject(row) ? parseRow(row) : null;
    if (parsed) {
      models.push(parsed);
    }
  }
  return dedupe(models);
};

const IMAGEN_PATTERN = /imagen/i;
const GOOGLE_MODEL_PREFIX = "models/";

const googleCapabilities = (
  id: string,
  methods: string[]
): ProviderCapability[] | null => {
  if (methods.includes("embedContent")) {
    return ["embeddings"];
  }
  if (methods.includes("generateContent")) {
    return IMAGE_MODEL_PATTERN.test(id)
      ? ["image"]
      : ["text", "vision", "tools"];
  }
  if (methods.includes("predict") && IMAGEN_PATTERN.test(id)) {
    return ["image"];
  }
  return null;
};

const parseGoogleRow = (row: Json): ProviderModel | null => {
  const rawName = asString(row.name);
  if (!rawName) {
    return null;
  }
  const id = rawName.startsWith(GOOGLE_MODEL_PREFIX)
    ? rawName.slice(GOOGLE_MODEL_PREFIX.length)
    : rawName;
  if (SKIPPED_MODEL_PATTERN.test(id)) {
    return null;
  }
  const capabilities = googleCapabilities(
    id,
    asStringList(row.supportedGenerationMethods)
  );
  return capabilities
    ? {
        id,
        name: asString(row.displayName) ?? id,
        capabilities,
        contextLength: asNumber(row.inputTokenLimit),
      }
    : null;
};

/**
 * Gemini `GET /v1beta/models`: `{ models: [{ name: "models/x", displayName,
 * supportedGenerationMethods, inputTokenLimit }] }`. A model that can
 * `generateContent` is a text model unless its id says image; one that can
 * `embedContent` is an embedding model.
 */
export const parseGoogleModels = (json: unknown): ProviderModel[] =>
  isObject(json) ? parseRows(json.models, parseGoogleRow) : [];

const openRouterCapabilities = (row: Json): ProviderCapability[] => {
  const architecture = isObject(row.architecture) ? row.architecture : {};
  const input = asStringList(architecture.input_modalities);
  const output = asStringList(architecture.output_modalities);
  const parameters = asStringList(row.supported_parameters);
  const capabilities: ProviderCapability[] = [];
  if (output.includes("image")) {
    capabilities.push("image");
  }
  if (output.length === 0 || output.includes("text")) {
    capabilities.push("text");
    if (input.includes("image")) {
      capabilities.push("vision");
    }
    if (parameters.includes("tools")) {
      capabilities.push("tools");
    }
  }
  if (output.includes("embeddings")) {
    capabilities.push("embeddings");
  }
  return capabilities;
};

const parseOpenRouterRow = (row: Json): ProviderModel | null => {
  const id = asString(row.id);
  const capabilities = openRouterCapabilities(row);
  return id && capabilities.length > 0
    ? {
        id,
        name: asString(row.name) ?? id,
        capabilities,
        contextLength: asNumber(row.context_length),
      }
    : null;
};

/**
 * OpenRouter `GET /api/v1/models`: each model lists its input and output
 * modalities and its supported parameters, so nothing is guessed.
 */
export const parseOpenRouterModels = (json: unknown): ProviderModel[] =>
  isObject(json) ? parseRows(json.data, parseOpenRouterRow) : [];

const mistralCapabilities = (
  id: string,
  flags: Json | null
): ProviderCapability[] | null => {
  if (EMBEDDING_MODEL_PATTERN.test(id)) {
    return ["embeddings"];
  }
  if (!flags) {
    return inferCapabilities(id);
  }
  if (flags.completion_chat !== true) {
    return null;
  }
  const capabilities: ProviderCapability[] = ["text"];
  if (flags.function_calling === true) {
    capabilities.push("tools");
  }
  if (flags.vision === true) {
    capabilities.push("vision");
  }
  return capabilities;
};

const parseMistralRow = (row: Json): ProviderModel | null => {
  const id = asString(row.id);
  if (!id || SKIPPED_MODEL_PATTERN.test(id)) {
    return null;
  }
  const capabilities = mistralCapabilities(
    id,
    isObject(row.capabilities) ? row.capabilities : null
  );
  return capabilities
    ? {
        id,
        name: asString(row.name) ?? id,
        capabilities,
        contextLength: asNumber(row.max_context_length),
      }
    : null;
};

/** Mistral `GET /v1/models`: OpenAI shape plus a `capabilities` object per model. */
export const parseMistralModels = (json: unknown): ProviderModel[] =>
  isObject(json) ? parseRows(json.data, parseMistralRow) : [];

export const parseModelList = (
  kind: ModelListKind,
  json: unknown
): ProviderModel[] => {
  switch (kind) {
    case "openai":
    case "together":
      return parseOpenAIModels(json);
    case "anthropic":
      return parseAnthropicModels(json);
    case "google":
      return parseGoogleModels(json);
    case "openrouter":
      return parseOpenRouterModels(json);
    case "mistral":
      return parseMistralModels(json);
    case "static":
      return [];
    default:
      return [];
  }
};

/** Anthropic and Gemini page their lists; this reads the cursor for the next page. */
export const nextPageCursor = (
  kind: ModelListKind,
  json: unknown
): string | undefined => {
  if (!isObject(json)) {
    return;
  }
  if (kind === "anthropic") {
    return json.has_more === true ? asString(json.last_id) : undefined;
  }
  if (kind === "google") {
    return asString(json.nextPageToken);
  }
  return;
};

export const modelsWith = (
  models: readonly ProviderModel[],
  capability: ProviderCapability
): ProviderModel[] =>
  models.filter((entry) => entry.capabilities.includes(capability));
