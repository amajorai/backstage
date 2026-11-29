import { create } from "zustand";
import { getProvider, type ProviderModel } from "@/lib/ai-providers/catalog";
import {
  listProviderModels,
  type ModelListResult,
} from "@/lib/ai-providers/fetch-models";
import { connectProvider } from "@/lib/ai-providers/sdk";
import type { ProviderEndpoints } from "@/lib/ai-providers/settings";

interface ProviderModelsState {
  /** Live or fallback lists per provider id, for this session. */
  lists: Record<string, ModelListResult>;
  loading: Record<string, boolean>;
  /** Reads (or re-reads) a provider's list with its saved key. */
  refresh: (
    providerId: string,
    endpoints: ProviderEndpoints
  ) => Promise<ModelListResult>;
  /** Stores a list read elsewhere, for example by the key dialog's Test button. */
  remember: (providerId: string, result: ModelListResult) => void;
}

const fallback = (providerId: string, error?: string): ModelListResult => ({
  models: [...(getProvider(providerId)?.staticModels ?? [])],
  source: "static",
  error,
});

export const useProviderModelsStore = create<ProviderModelsState>()(
  (set, get) => ({
    lists: {},
    loading: {},

    refresh: async (providerId, endpoints) => {
      set((state) => ({ loading: { ...state.loading, [providerId]: true } }));
      let result: ModelListResult;
      try {
        const connection = await connectProvider(providerId, endpoints);
        result = await listProviderModels(connection);
      } catch (error) {
        result = fallback(
          providerId,
          error instanceof Error ? error.message : String(error)
        );
      }
      set((state) => ({
        lists: { ...state.lists, [providerId]: result },
        loading: { ...state.loading, [providerId]: false },
      }));
      return get().lists[providerId] ?? result;
    },

    remember: (providerId, result) =>
      set((state) => ({ lists: { ...state.lists, [providerId]: result } })),
  })
);

/** The models to offer for a provider: the session's list, else the catalog's. */
export const modelsForProvider = (
  lists: Record<string, ModelListResult>,
  providerId: string
): ProviderModel[] =>
  lists[providerId]?.models ?? getProvider(providerId)?.staticModels ?? [];
