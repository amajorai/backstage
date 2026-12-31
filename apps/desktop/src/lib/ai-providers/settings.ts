// AI settings that are not secret: which provider and model each built-in
// feature uses, which assistant the chat panel talks to, and the endpoint
// details some providers need. Stored in settings.json under `ai_settings`
// with a `schemaVersion`, read through `migrateAiSettings`. Keys live in the
// OS secure storage (`keys.ts`), never here.

import { isProviderId } from "./catalog";

export const AI_SETTINGS_FIELD = "ai_settings";
export const AI_SETTINGS_SCHEMA_VERSION = 1;

/** A provider and one of its models. */
export interface ProviderModelRef {
  /** Empty while the user has picked the provider but no model yet. */
  modelId: string;
  providerId: string;
}

export type TextRoute =
  | ({ kind: "provider" } & ProviderModelRef)
  | { kind: "agent"; agentId: string };

export type ImageRoute = { kind: "provider" } & ProviderModelRef;

/**
 * "auto" is the behavior before providers existed: the local engine when the
 * build has it, Gemini otherwise.
 */
export type EmbeddingRoute =
  | { kind: "auto" }
  | { kind: "local" }
  | ({ kind: "provider" } & ProviderModelRef);

/**
 * Which assistant the chat panel uses: an ACP agent (the one picked in the
 * panel) or the Backstage agent on `agentModel`.
 */
export interface ChatRoute {
  kind: "acp" | "backstage";
}

export interface ProviderEndpoints {
  azure?: { resourceName: string };
  bedrock?: { region: string };
  custom?: { baseUrl: string };
  lmstudio?: { baseUrl: string };
  ollama?: { baseUrl: string };
}

export interface AiSettingsV1 {
  /** Provider and model of the Backstage agent; null until one is picked. */
  agentModel: ProviderModelRef | null;
  chat: ChatRoute;
  endpoints: ProviderEndpoints;
  routing: {
    embeddings: EmbeddingRoute;
    images: ImageRoute;
    text: TextRoute;
  };
  schemaVersion: 1;
}

export type AiSettings = AiSettingsV1;

/** Gemini stays the default so a saved Gemini key keeps every feature working. */
export const DEFAULT_TEXT_ROUTE: { kind: "provider" } & ProviderModelRef = {
  kind: "provider",
  providerId: "google",
  modelId: "gemini-flash-lite-latest",
};

export const DEFAULT_IMAGE_ROUTE: ImageRoute = {
  kind: "provider",
  providerId: "google",
  modelId: "gemini-3.1-flash-image-preview",
};

export const defaultAiSettings = (): AiSettings => ({
  schemaVersion: 1,
  routing: {
    text: { ...DEFAULT_TEXT_ROUTE },
    images: { ...DEFAULT_IMAGE_ROUTE },
    embeddings: { kind: "auto" },
  },
  chat: { kind: "acp" },
  agentModel: null,
  endpoints: {},
});

/** Settings from before `ai_settings` existed that decide the first routing. */
export interface LegacyAiSettings {
  /** The "Active agent" for text tasks; null meant Gemini. */
  acpTextGenAgentId: string | null;
}

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const nonEmpty = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

/**
 * An empty model is kept: a provider without a known model list starts with
 * one, and the feature then asks for a model instead of moving to Gemini.
 */
const readRef = (raw: Raw): ProviderModelRef | null =>
  nonEmpty(raw.providerId) &&
  isProviderId(raw.providerId) &&
  typeof raw.modelId === "string"
    ? { providerId: raw.providerId, modelId: raw.modelId.trim() }
    : null;

const readTextRoute = (value: unknown): TextRoute => {
  if (isObject(value)) {
    if (value.kind === "agent" && nonEmpty(value.agentId)) {
      return { kind: "agent", agentId: value.agentId };
    }
    const ref = value.kind === "provider" ? readRef(value) : null;
    if (ref) {
      return { kind: "provider", ...ref };
    }
  }
  return { ...DEFAULT_TEXT_ROUTE };
};

const readImageRoute = (value: unknown): ImageRoute => {
  const ref = isObject(value) && value.kind === "provider" && readRef(value);
  return ref ? { kind: "provider", ...ref } : { ...DEFAULT_IMAGE_ROUTE };
};

const readEmbeddingRoute = (value: unknown): EmbeddingRoute => {
  if (isObject(value)) {
    if (value.kind === "local") {
      return { kind: "local" };
    }
    const ref = value.kind === "provider" ? readRef(value) : null;
    if (ref) {
      return { kind: "provider", ...ref };
    }
  }
  return { kind: "auto" };
};

const readChatRoute = (value: unknown): ChatRoute => ({
  kind: isObject(value) && value.kind === "backstage" ? "backstage" : "acp",
});

const readAgentModel = (value: unknown): ProviderModelRef | null =>
  isObject(value) ? readRef(value) : null;

const readEndpoint = <K extends string>(
  value: unknown,
  field: K
): Record<K, string> | undefined =>
  isObject(value) && nonEmpty(value[field])
    ? ({ [field]: value[field].trim() } as Record<K, string>)
    : undefined;

const ENDPOINT_FIELDS = [
  ["azure", "resourceName"],
  ["bedrock", "region"],
  ["custom", "baseUrl"],
  ["ollama", "baseUrl"],
  ["lmstudio", "baseUrl"],
] as const;

/** Keeps endpoints this version does not know; drops known ones that are invalid. */
const readEndpoints = (value: unknown): ProviderEndpoints => {
  const raw: Raw = isObject(value) ? value : {};
  const known = new Set<string>(ENDPOINT_FIELDS.map(([provider]) => provider));
  const out: Raw = {};
  for (const [key, entry] of Object.entries(raw)) {
    if (!known.has(key)) {
      out[key] = entry;
    }
  }
  for (const [provider, field] of ENDPOINT_FIELDS) {
    const endpoint = readEndpoint(raw[provider], field);
    if (endpoint) {
      out[provider] = endpoint;
    }
  }
  return out as ProviderEndpoints;
};

/**
 * v0 (nothing stored) to v1. A user who had picked an ACP agent as the
 * "Active agent" keeps it for text features; everyone else keeps Gemini.
 */
export const migrateV0ToV1 = (data: Raw, legacy: LegacyAiSettings): Raw => {
  const defaults = defaultAiSettings();
  const text: TextRoute = nonEmpty(legacy.acpTextGenAgentId)
    ? { kind: "agent", agentId: legacy.acpTextGenAgentId }
    : defaults.routing.text;
  return {
    ...data,
    schemaVersion: 1,
    routing: { ...defaults.routing, text },
    chat: defaults.chat,
    agentModel: defaults.agentModel,
    endpoints: defaults.endpoints,
  };
};

type Migration = (data: Raw) => Raw;

/**
 * The v{n} to v{n+1} steps, run in order on read. Kept here rather than in
 * the shared helper so the legacy input travels with the step that needs it.
 */
const runMigrations = (raw: unknown, legacy: LegacyAiSettings): Raw => {
  const migrations: Record<number, Migration> = {
    0: (data) => migrateV0ToV1(data, legacy),
  };
  let current: Raw = isObject(raw) ? { ...raw } : {};
  if (typeof current.schemaVersion !== "number") {
    current = { ...current, schemaVersion: 0 };
  }
  let version = current.schemaVersion as number;
  while (version < AI_SETTINGS_SCHEMA_VERSION) {
    const step = migrations[version];
    if (!step) {
      break;
    }
    current = step(current);
    version = current.schemaVersion as number;
  }
  return current;
};

/**
 * Reads stored AI settings of any version. Unknown fields are kept so a newer
 * app's data survives a round trip through this version; invalid values fall
 * back to the defaults that match the old behavior.
 */
export const migrateAiSettings = (
  raw: unknown,
  legacy: LegacyAiSettings
): AiSettings & Raw => {
  const migrated = runMigrations(raw, legacy);
  const routing = isObject(migrated.routing) ? migrated.routing : {};
  return {
    ...migrated,
    schemaVersion: Math.max(
      AI_SETTINGS_SCHEMA_VERSION,
      typeof migrated.schemaVersion === "number" ? migrated.schemaVersion : 0
    ) as 1,
    routing: {
      ...routing,
      text: readTextRoute(routing.text),
      images: readImageRoute(routing.images),
      embeddings: readEmbeddingRoute(routing.embeddings),
    },
    chat: readChatRoute(migrated.chat),
    agentModel: readAgentModel(migrated.agentModel),
    endpoints: readEndpoints(migrated.endpoints),
  };
};
