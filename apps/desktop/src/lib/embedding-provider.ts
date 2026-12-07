import { invoke } from "@tauri-apps/api/core";
import { parseDataUrl } from "@/lib/ai-providers/data-url";
import {
  describeImageForSearch,
  embedTextWithProvider,
} from "@/lib/ai-providers/embeddings";
import {
  embeddingModelVersion,
  type ResolvedEmbeddingRoute,
  resolveEmbeddingRoute,
} from "@/lib/ai-providers/routing";
import { generateFeatureText } from "@/lib/ai-providers/text";
import {
  downloadEmbeddingModels,
  getEmbeddingModelStatus,
  EMBEDDING_MODEL_VERSION as LOCAL_MODEL_VERSION,
  embedImage as localEmbedImage,
  embedText as localEmbedText,
} from "@/lib/local-embedding";
import { logger } from "@/lib/logger";
import { loadAiSettings } from "@/stores/use-ai-settings-store";

/**
 * Embedding provider abstraction. Settings > AI picks where search vectors
 * come from: "auto" (the behavior before providers existed: the local
 * fastembed/ONNX engine when the build ships it, Gemini otherwise), the local
 * engine, or a cloud provider. Every vector is stored with a model_version
 * label, and switching models purges the others, so two vector spaces are
 * never KNN-compared.
 */

/** model_version label for Gemini fallback vectors. Distinct from the local
 * nomic label so `clearEmbeddingsOtherModel` purges one when the other is in use. */
export const GEMINI_MODEL_VERSION = "text-embedding-004";

export type EmbeddingProvider = "local" | "gemini" | "cloud";

let localAvailable: boolean | null = null;

/** Whether this build ships the local engine. Cached (compile-time constant). */
export async function isLocalEmbeddingAvailable(): Promise<boolean> {
  if (localAvailable === null) {
    try {
      localAvailable = await invoke<boolean>("local_embeddings_available");
    } catch (err) {
      logger.error({ err }, "[Embedding] Capability check failed");
      localAvailable = false;
    }
  }
  return localAvailable;
}

type ActiveRoute =
  | { ok: true; route: ResolvedEmbeddingRoute }
  | { ok: false; reason: string };

const activeRoute = async (): Promise<ActiveRoute> => {
  const [{ settings, isReady }, localEmbeddings] = await Promise.all([
    loadAiSettings(),
    isLocalEmbeddingAvailable(),
  ]);
  const result = resolveEmbeddingRoute(settings.routing.embeddings, {
    agentIds: [],
    ready: isReady,
    localEmbeddings,
  });
  return result.ok
    ? { ok: true, route: result.value }
    : { ok: false, reason: result.reason };
};

const requireRoute = async (): Promise<ResolvedEmbeddingRoute> => {
  const active = await activeRoute();
  if (!active.ok) {
    throw new Error(active.reason);
  }
  return active.route;
};

const versionOf = (route: ResolvedEmbeddingRoute): string =>
  route.kind === "local" ? LOCAL_MODEL_VERSION : embeddingModelVersion(route);

const providerKind = (route: ResolvedEmbeddingRoute): EmbeddingProvider => {
  if (route.kind === "local") {
    return "local";
  }
  return route.providerId === "google" ? "gemini" : "cloud";
};

/** The model_version label stored alongside vectors produced right now. */
export async function getActiveEmbeddingModelVersion(): Promise<string> {
  const active = await activeRoute();
  if (active.ok) {
    return versionOf(active.route);
  }
  // Nothing can embed; keep the label the build would use by default so a
  // purge does not wipe vectors that are still valid.
  return (await isLocalEmbeddingAvailable())
    ? LOCAL_MODEL_VERSION
    : GEMINI_MODEL_VERSION;
}

export interface EmbeddingProviderStatus {
  modelVersion: string;
  provider: EmbeddingProvider;
  /** Whether embedding can run now (local model installed / provider key present). */
  ready: boolean;
  /** Human-readable reason when not ready. */
  reason?: string;
}

export async function getEmbeddingProviderStatus(): Promise<EmbeddingProviderStatus> {
  const active = await activeRoute();
  if (!active.ok) {
    const local = await isLocalEmbeddingAvailable();
    return {
      provider: local ? "local" : "gemini",
      ready: false,
      modelVersion: local ? LOCAL_MODEL_VERSION : GEMINI_MODEL_VERSION,
      reason: active.reason,
    };
  }
  const { route } = active;
  if (route.kind === "provider") {
    return {
      provider: providerKind(route),
      ready: true,
      modelVersion: versionOf(route),
    };
  }
  try {
    const status = await getEmbeddingModelStatus();
    return {
      provider: "local",
      ready: status.installed,
      modelVersion: LOCAL_MODEL_VERSION,
      reason: status.installed ? undefined : "Local model not installed yet",
    };
  } catch (err) {
    logger.error({ err }, "[Embedding] Local status check failed");
    return {
      provider: "local",
      ready: false,
      modelVersion: LOCAL_MODEL_VERSION,
      reason: "Local embedding engine unavailable",
    };
  }
}

/** Embed a thumbnail image, returning the vector and the model_version to store. */
export async function embedImageForIndex(
  dataUrl: string
): Promise<{ embedding: number[]; modelVersion: string }> {
  const route = await requireRoute();
  if (route.kind === "local") {
    return {
      embedding: await localEmbedImage(dataUrl),
      modelVersion: LOCAL_MODEL_VERSION,
    };
  }
  const { settings } = await loadAiSettings();
  const description = await describeImageForSearch(
    route,
    settings.endpoints,
    parseDataUrl(dataUrl, "image/webp"),
    (prompt) => generateFeatureText({ prompt, image: dataUrl })
  );
  return {
    embedding: await embedTextWithProvider(
      route,
      settings.endpoints,
      description
    ),
    modelVersion: versionOf(route),
  };
}

/** Embed a text query for KNN search. */
export async function embedQueryText(text: string): Promise<number[]> {
  const route = await requireRoute();
  if (route.kind === "local") {
    return await localEmbedText(text);
  }
  const { settings } = await loadAiSettings();
  return await embedTextWithProvider(route, settings.endpoints, text);
}

/**
 * Ensure the active provider is ready to embed. Downloads the local models when
 * search runs on the local engine; a no-op for cloud providers (nothing to
 * install, readiness is just a key, surfaced via getEmbeddingProviderStatus).
 */
export async function ensureEmbeddingModelsReady(): Promise<void> {
  const active = await activeRoute();
  if (active.ok && active.route.kind === "local") {
    await downloadEmbeddingModels();
  }
}
