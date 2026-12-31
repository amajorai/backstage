// Decides which provider and model a built-in feature runs on right now.
// Pure: the caller says which providers are ready (key saved, endpoint set)
// and which agents exist. A routed provider that is not ready falls back to
// Gemini when a Gemini key is saved, which is how the app worked before
// providers existed. Embeddings never fall back: vectors from two models
// cannot be compared, so a silent switch would break search.

import { getProvider } from "./catalog";
import {
  type AiSettings,
  DEFAULT_IMAGE_ROUTE,
  DEFAULT_TEXT_ROUTE,
  type EmbeddingRoute,
  type ImageRoute,
  type ProviderModelRef,
  type TextRoute,
} from "./settings";

export type RouteResult<T> =
  | { ok: true; value: T; fellBack: boolean }
  | { ok: false; reason: string };

export interface RouteContext {
  /** Ids of the ACP agents configured in settings. */
  agentIds: readonly string[];
  /** Whether the build ships the local embedding engine. */
  localEmbeddings?: boolean;
  ready: (providerId: string) => boolean;
}

export type ResolvedTextRoute =
  | ({ kind: "provider" } & ProviderModelRef)
  | { kind: "agent"; agentId: string };

export type ResolvedEmbeddingRoute =
  | { kind: "local" }
  | ({ kind: "provider" } & ProviderModelRef);

const providerName = (providerId: string): string =>
  getProvider(providerId)?.name ?? providerId;

const missingKey = (providerId: string, feature: string): string =>
  `Add a key for ${providerName(providerId)} in Settings > AI, or pick another provider for ${feature}.`;

const missingModel = (providerId: string, feature: string): string =>
  `Pick a model for ${providerName(providerId)} in Settings > AI, or pick another provider for ${feature}.`;

const toRef = (ref: ProviderModelRef): ProviderModelRef => ({
  providerId: ref.providerId,
  modelId: ref.modelId,
});

const fallbackTo = <T extends ProviderModelRef>(
  wanted: ProviderModelRef,
  fallback: T,
  context: RouteContext,
  feature: string
): RouteResult<ProviderModelRef> => {
  if (context.ready(wanted.providerId)) {
    return wanted.modelId
      ? { ok: true, value: toRef(wanted), fellBack: false }
      : { ok: false, reason: missingModel(wanted.providerId, feature) };
  }
  if (
    wanted.providerId !== fallback.providerId &&
    context.ready(fallback.providerId)
  ) {
    return { ok: true, value: toRef(fallback), fellBack: true };
  }
  return { ok: false, reason: missingKey(wanted.providerId, feature) };
};

export const resolveTextRoute = (
  route: TextRoute,
  context: RouteContext
): RouteResult<ResolvedTextRoute> => {
  if (route.kind === "agent") {
    if (context.agentIds.includes(route.agentId)) {
      return {
        ok: true,
        value: { kind: "agent", agentId: route.agentId },
        fellBack: false,
      };
    }
    if (context.ready(DEFAULT_TEXT_ROUTE.providerId)) {
      return {
        ok: true,
        value: { kind: "provider", ...toRef(DEFAULT_TEXT_ROUTE) },
        fellBack: true,
      };
    }
    return {
      ok: false,
      reason:
        "The agent chosen for text in Settings > AI is gone. Pick another agent or a provider.",
    };
  }
  const result = fallbackTo(route, DEFAULT_TEXT_ROUTE, context, "text");
  return result.ok
    ? {
        ok: true,
        value: { kind: "provider", ...result.value },
        fellBack: result.fellBack,
      }
    : result;
};

export const resolveImageRoute = (
  route: ImageRoute,
  context: RouteContext
): RouteResult<ProviderModelRef> =>
  fallbackTo(route, DEFAULT_IMAGE_ROUTE, context, "images");

/** The Gemini model the "auto" route used before providers existed. 768 numbers per vector. */
export const LEGACY_GEMINI_EMBEDDING: ProviderModelRef = {
  providerId: "google",
  modelId: "text-embedding-004",
};

export const resolveEmbeddingRoute = (
  route: EmbeddingRoute,
  context: RouteContext
): RouteResult<ResolvedEmbeddingRoute> => {
  if (route.kind === "auto") {
    if (context.localEmbeddings) {
      return { ok: true, value: { kind: "local" }, fellBack: false };
    }
    return context.ready(LEGACY_GEMINI_EMBEDDING.providerId)
      ? {
          ok: true,
          value: { kind: "provider", ...LEGACY_GEMINI_EMBEDDING },
          fellBack: false,
        }
      : {
          ok: false,
          reason:
            "Add a Gemini key or pick a provider for search in Settings > AI to enable semantic search on this build.",
        };
  }
  if (route.kind === "local") {
    return context.localEmbeddings
      ? { ok: true, value: { kind: "local" }, fellBack: false }
      : {
          ok: false,
          reason:
            "This build has no local search engine. Pick a provider for search in Settings > AI.",
        };
  }
  if (!context.ready(route.providerId)) {
    return { ok: false, reason: missingKey(route.providerId, "search") };
  }
  return route.modelId
    ? {
        ok: true,
        value: { kind: "provider", ...toRef(route) },
        fellBack: false,
      }
    : { ok: false, reason: missingModel(route.providerId, "search") };
};

/** The model_version label stored next to each vector, so vectors of different models never mix. */
export const embeddingModelVersion = (ref: ProviderModelRef): string => {
  // The Gemini fallback stored plain "text-embedding-004" before providers
  // existed. Keep that label so those vectors stay valid.
  if (
    ref.providerId === LEGACY_GEMINI_EMBEDDING.providerId &&
    ref.modelId === LEGACY_GEMINI_EMBEDDING.modelId
  ) {
    return LEGACY_GEMINI_EMBEDDING.modelId;
  }
  return `${ref.providerId}:${ref.modelId}`;
};

/** The first known model of a provider that can do `capability`, if any. */
export const defaultModelFor = (
  providerId: string,
  capability: "text" | "image"
): string | undefined =>
  getProvider(providerId)?.staticModels.find((entry) =>
    entry.capabilities.includes(capability)
  )?.id;

/**
 * After a key is added: features whose routed provider cannot run move to
 * the new provider, so a user with only (say) an OpenAI key gets working
 * text and image features without visiting the routing settings. Routes that
 * already work, agent routes and search are left alone.
 */
export const adoptProvider = (
  settings: AiSettings,
  providerId: string,
  ready: (providerId: string) => boolean
): AiSettings => {
  if (!ready(providerId)) {
    return settings;
  }
  const routing = { ...settings.routing };
  const textModel = defaultModelFor(providerId, "text");
  if (
    routing.text.kind === "provider" &&
    !ready(routing.text.providerId) &&
    textModel
  ) {
    routing.text = { kind: "provider", providerId, modelId: textModel };
  }
  const imageModel = defaultModelFor(providerId, "image");
  if (!ready(routing.images.providerId) && imageModel) {
    routing.images = { kind: "provider", providerId, modelId: imageModel };
  }
  return { ...settings, routing };
};
