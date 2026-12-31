import { load } from "@tauri-apps/plugin-store";
import { create } from "zustand";
import { PROVIDERS } from "@/lib/ai-providers/catalog";
import { hasProviderKey } from "@/lib/ai-providers/keys";
import { adoptProvider } from "@/lib/ai-providers/routing";
import { endpointReady } from "@/lib/ai-providers/sdk";
import {
  AI_SETTINGS_FIELD,
  type AiSettings,
  type ChatRoute,
  defaultAiSettings,
  type EmbeddingRoute,
  type ImageRoute,
  migrateAiSettings,
  type ProviderEndpoints,
  type ProviderModelRef,
  type TextRoute,
} from "@/lib/ai-providers/settings";
import { logger } from "@/lib/logger";
import { showSettingNotSaved } from "@/lib/setting-not-saved";
import { useAppSettingsStore } from "./use-app-settings-store";

const SETTINGS_STORE_NAME = "settings.json";

interface AiSettingsState {
  /** Call after a key is saved: refreshes key status and routes unrunnable features to it. */
  keyAdded: (providerId: string) => Promise<void>;
  /**
   * Whether each provider has a key saved; undefined when that could not be
   * read. Refreshed by `refreshKeys`.
   */
  keyed: Record<string, boolean | undefined>;
  loaded: boolean;
  settings: AiSettings;

  isReady: (providerId: string) => boolean;
  load: () => Promise<AiSettings>;
  refreshKeys: () => Promise<void>;
  setAgentModel: (model: ProviderModelRef | null) => Promise<void>;
  setChatRoute: (route: ChatRoute) => Promise<void>;
  setEmbeddingRoute: (route: EmbeddingRoute) => Promise<void>;
  setEndpoints: (endpoints: ProviderEndpoints) => Promise<void>;
  setImageRoute: (route: ImageRoute) => Promise<void>;
  setTextRoute: (route: TextRoute) => Promise<void>;
}

let loading: Promise<AiSettings> | null = null;

const persist = async (settings: AiSettings): Promise<void> => {
  const store = await load(SETTINGS_STORE_NAME, {
    defaults: {},
    autoSave: true,
  });
  await store.set(AI_SETTINGS_FIELD, settings);
  await store.save();
};

export const useAiSettingsStore = create<AiSettingsState>()((set, get) => {
  const update = async (
    change: (settings: AiSettings) => AiSettings
  ): Promise<void> => {
    const current = get().loaded ? get().settings : await get().load();
    const next = change(current);
    set({ settings: next });
    try {
      await persist(next);
    } catch (error) {
      logger.error({ err: error }, "[AI settings] Failed to save");
      await showSettingNotSaved(
        "Could not save the AI settings",
        "Your change works until you close Backstage. Try again to keep it."
      );
    }
  };

  return {
    settings: defaultAiSettings(),
    keyed: {},
    loaded: false,

    isReady: (providerId) => {
      const provider = PROVIDERS.find((entry) => entry.id === providerId);
      if (!provider) {
        return false;
      }
      const { settings, keyed } = get();
      if (!endpointReady(provider, settings.endpoints)) {
        return false;
      }
      if (provider.authKind === "local" || provider.id === "custom") {
        return true;
      }
      return keyed[provider.id] === true;
    },

    load: () => {
      if (get().loaded) {
        return Promise.resolve(get().settings);
      }
      if (!loading) {
        loading = (async () => {
          let raw: unknown;
          try {
            const store = await load(SETTINGS_STORE_NAME, {
              defaults: {},
              autoSave: false,
            });
            raw = await store.get<unknown>(AI_SETTINGS_FIELD);
          } catch (error) {
            logger.error({ err: error }, "[AI settings] Failed to load");
          }
          const { acpTextGenAgentId } = useAppSettingsStore.getState();
          const settings = migrateAiSettings(raw, { acpTextGenAgentId });
          set({ settings, loaded: true });
          const storedVersion =
            typeof raw === "object" && raw !== null && "schemaVersion" in raw
              ? raw.schemaVersion
              : undefined;
          if (storedVersion !== settings.schemaVersion) {
            // Write the migrated form once, so the routing picked from the
            // old "Active agent" does not change if that setting changes.
            await persist(settings).catch((error: unknown) => {
              logger.error({ err: error }, "[AI settings] Failed to save");
            });
          }
          await get().refreshKeys();
          return settings;
        })().finally(() => {
          loading = null;
        });
      }
      return loading;
    },

    refreshKeys: async () => {
      const entries = await Promise.all(
        PROVIDERS.filter((provider) => provider.authKind === "api-key").map(
          async (provider) => {
            try {
              return [provider.id, await hasProviderKey(provider.id)] as const;
            } catch {
              return [provider.id, undefined] as const;
            }
          }
        )
      );
      set({ keyed: Object.fromEntries(entries) });
    },

    keyAdded: async (providerId) => {
      await get().load();
      await get().refreshKeys();
      const before = get().settings;
      const after = adoptProvider(before, providerId, get().isReady);
      if (after !== before) {
        await update(() => after);
      }
    },

    setTextRoute: (route) =>
      update((settings) => ({
        ...settings,
        routing: { ...settings.routing, text: route },
      })),
    setImageRoute: (route) =>
      update((settings) => ({
        ...settings,
        routing: { ...settings.routing, images: route },
      })),
    setEmbeddingRoute: (route) =>
      update((settings) => ({
        ...settings,
        routing: { ...settings.routing, embeddings: route },
      })),
    setAgentModel: (model) =>
      update((settings) => ({ ...settings, agentModel: model })),
    setChatRoute: (route) =>
      update((settings) => ({ ...settings, chat: route })),
    setEndpoints: (endpoints) =>
      update((settings) => ({ ...settings, endpoints })),
  };
});

/** Loads AI settings (once) and returns them with a readiness check, for code outside React. */
export const loadAiSettings = async (): Promise<{
  isReady: (providerId: string) => boolean;
  settings: AiSettings;
}> => {
  const state = useAiSettingsStore.getState();
  const settings = await state.load();
  return { settings, isReady: useAiSettingsStore.getState().isReady };
};
