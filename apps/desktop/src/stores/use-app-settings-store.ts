import { load } from "@tauri-apps/plugin-store";
import { create } from "zustand";
import { messageOf } from "@/lib/error-message";
import { logger } from "@/lib/logger";
import { showSettingNotSaved } from "@/lib/setting-not-saved";
import { AUTO_TIME_ZONE } from "@/lib/time-zone";
import type { AcpAgent } from "./acp-agent";

const SETTINGS_STORE_NAME = "settings.json";

/**
 * Settings that no longer exist. They are removed from disk on load so an
 * old install keeps no hidden state. "experimental_features_enabled" was the
 * switch that unlocked unfinished features; the features now ship or are left
 * out by `lib/release-features.ts`.
 */
export const RETIRED_SETTING_FIELDS = [
  "experimental_features_enabled",
] as const;

export type AppTheme = "light" | "dark" | "system";

/** Read by the inline script in index.html so the right theme is painted on
 * the very first frame, before settings have loaded. Keep the key in sync. */
const THEME_CACHE_KEY = "backstage:theme";
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
let currentTheme: AppTheme = "dark";

function applyTheme(theme: AppTheme) {
  currentTheme = theme;
  const isDark = theme === "system" ? systemDark.matches : theme === "dark";
  document.documentElement.classList.toggle("dark", isDark);
  try {
    localStorage.setItem(THEME_CACHE_KEY, theme);
  } catch {
    // Storage can be unavailable; the theme still applies for this session.
  }
}

// "System" follows the OS live, not only at launch.
systemDark.addEventListener("change", () => {
  if (currentTheme === "system") {
    applyTheme("system");
  }
});
export type BgRemovalQuality = "fast" | "balanced" | "best";
export type BgRemovalProvider = "imgly" | "briaai" | "briaai2";

export type { AcpAgent, AcpAgentEnvVar } from "./acp-agent";

export const BG_REMOVAL_MODEL_MAP: Record<BgRemovalQuality, string> = {
  fast: "isnet_quint8",
  balanced: "isnet_fp16",
  best: "isnet",
};

/** Every saved setting, as the app sees it. */
interface SavedSettings {
  /** A zone picked by hand, or "auto" for the computer's. See lib/time-zone. */
  timeZone: string;
  seasonalEffectsEnabled: boolean;
  theme: AppTheme;
  bgRemovalQuality: BgRemovalQuality;
  bgRemovalProvider: BgRemovalProvider;
  bgRemovalGeminiEnabled: boolean;
  bgRemovalGeminiModel: string;
  bgRemovalGeminiColor: string;
  bgRemovalGeminiAutoRemove: boolean;
  autoCheckForUpdates: boolean;
  betaUpdatesEnabled: boolean;
  persistTabs: boolean;
  analyticsEnabled: boolean;
  loggingEnabled: boolean;
  semanticSearchEnabled: boolean;
  embeddingIdleTimeoutSecs: number;
  acpAgents: AcpAgent[];
  acpTextGenAgentId: string | null;
  rememberWindowBounds: boolean;
  saveSearchHistory: boolean;
  showFolderBadges: boolean;
  onboardingCompleted: boolean;
  soundsEnabled: boolean;
  mcpPort: number;
  /** The local MCP bridge listens only while this is on. Off by default. */
  mcpBridgeEnabled: boolean;
  /** The saved style a new recording or import gets; null for none. */
  defaultEditStyleId: string | null;
}

type SettingName = keyof SavedSettings;

/**
 * The key each setting has on disk (never rename one) and its value on a
 * first start. `mcp_bridge_enabled` is also read by `http_bridge/mod.rs` at
 * launch: keep the name in sync there.
 */
const FIELDS: {
  [K in SettingName]: { key: string; initial: SavedSettings[K] };
} = {
  timeZone: { key: "time_zone", initial: AUTO_TIME_ZONE },
  seasonalEffectsEnabled: { key: "seasonal_effects_enabled", initial: true },
  theme: { key: "app_theme", initial: "dark" },
  bgRemovalQuality: { key: "bg_removal_quality", initial: "balanced" },
  bgRemovalProvider: { key: "bg_removal_provider", initial: "imgly" },
  bgRemovalGeminiEnabled: { key: "bg_removal_gemini_enabled", initial: false },
  bgRemovalGeminiModel: {
    key: "bg_removal_gemini_model",
    initial: "gemini-2.5-flash-image",
  },
  bgRemovalGeminiColor: { key: "bg_removal_gemini_color", initial: "#00ff00" },
  bgRemovalGeminiAutoRemove: {
    key: "bg_removal_gemini_auto_remove",
    initial: true,
  },
  autoCheckForUpdates: { key: "auto_check_for_updates", initial: true },
  betaUpdatesEnabled: { key: "beta_updates_enabled", initial: false },
  persistTabs: { key: "persist_tabs", initial: false },
  analyticsEnabled: { key: "analytics_enabled", initial: true },
  loggingEnabled: { key: "logging_enabled", initial: true },
  semanticSearchEnabled: { key: "semantic_search_enabled", initial: false },
  embeddingIdleTimeoutSecs: {
    key: "embedding_idle_timeout_secs",
    initial: 300,
  },
  acpAgents: { key: "acp_agents", initial: [] },
  acpTextGenAgentId: { key: "acp_text_gen_agent_id", initial: null },
  rememberWindowBounds: { key: "remember_window_bounds", initial: false },
  saveSearchHistory: { key: "save_search_history", initial: true },
  showFolderBadges: { key: "show_folder_badges", initial: true },
  onboardingCompleted: { key: "onboarding_completed", initial: false },
  soundsEnabled: { key: "sounds_enabled", initial: true },
  mcpPort: { key: "mcp_port", initial: 37_842 },
  mcpBridgeEnabled: { key: "mcp_bridge_enabled", initial: false },
  defaultEditStyleId: { key: "default_edit_style_id", initial: null },
};

const SETTING_NAMES = Object.keys(FIELDS) as SettingName[];

const initialSettings = (): SavedSettings =>
  Object.fromEntries(
    SETTING_NAMES.map((name) => [name, FIELDS[name].initial])
  ) as unknown as SavedSettings;

interface AppSettingsState extends SavedSettings {
  previewSeasonTheme: import("@/components/snow-flakes").SeasonalTheme | null;
  isInitialLoadDone: boolean;

  // Actions
  setPreviewSeasonTheme: (
    theme: import("@/components/snow-flakes").SeasonalTheme | null
  ) => void;
  setTimeZone: (timeZone: string) => Promise<void>;
  setSeasonalEffectsEnabled: (enabled: boolean) => Promise<void>;
  setTheme: (theme: AppTheme) => Promise<void>;
  setBgRemovalQuality: (quality: BgRemovalQuality) => Promise<void>;
  setBgRemovalProvider: (provider: BgRemovalProvider) => Promise<void>;
  setBgRemovalGeminiEnabled: (enabled: boolean) => Promise<void>;
  setBgRemovalGeminiModel: (model: string) => Promise<void>;
  setBgRemovalGeminiColor: (color: string) => Promise<void>;
  setBgRemovalGeminiAutoRemove: (autoRemove: boolean) => Promise<void>;
  setAutoCheckForUpdates: (enabled: boolean) => Promise<void>;
  setBetaUpdatesEnabled: (enabled: boolean) => Promise<void>;
  setPersistTabs: (enabled: boolean) => Promise<void>;
  setAnalyticsEnabled: (enabled: boolean) => Promise<void>;
  setLoggingEnabled: (enabled: boolean) => Promise<void>;
  setSemanticSearchEnabled: (enabled: boolean) => Promise<void>;
  setEmbeddingIdleTimeoutSecs: (secs: number) => Promise<void>;
  setAcpAgents: (agents: AcpAgent[]) => Promise<void>;
  setAcpTextGenAgentId: (id: string | null) => Promise<void>;
  setRememberWindowBounds: (enabled: boolean) => Promise<void>;
  setSaveSearchHistory: (enabled: boolean) => Promise<void>;
  setShowFolderBadges: (enabled: boolean) => Promise<void>;
  setOnboardingCompleted: (completed: boolean) => Promise<void>;
  setSoundsEnabled: (enabled: boolean) => Promise<void>;
  setMcpPort: (port: number) => Promise<void>;
  setMcpBridgeEnabled: (enabled: boolean) => Promise<void>;
  setDefaultEditStyleId: (styleId: string | null) => Promise<void>;
  loadSettings: () => Promise<void>;
}

type SettingsFile = Awaited<ReturnType<typeof load>>;

/**
 * Writes one setting to disk. Throws when it cannot be saved, so the caller
 * keeps the old value on screen.
 */
async function saveToDisk<K extends SettingName>(
  name: K,
  value: SavedSettings[K]
) {
  const store = await load(SETTINGS_STORE_NAME, {
    defaults: {},
    autoSave: true,
  });
  await store.set(FIELDS[name].key, value);
  await store.save();
}

/**
 * Deletes the retired keys that are still on disk. A failure is logged and
 * tried again at the next start: the values are never read either way.
 */
async function removeRetiredSettings(
  store: SettingsFile,
  all: ReadonlyMap<string, unknown>
) {
  const found = RETIRED_SETTING_FIELDS.filter((key) => all.has(key));
  if (found.length === 0) {
    return;
  }
  try {
    for (const key of found) {
      await store.delete(key);
    }
    await store.save();
    logger.info({ keys: found }, "[Settings] Removed retired settings");
  } catch (error) {
    logger.warn({ err: error }, "[Settings] Could not remove retired settings");
  }
}

export const useAppSettingsStore = create<AppSettingsState>()((set) => {
  /**
   * Saves a setting, then shows it. When it cannot be saved the old value
   * stays and the user is told. `after` runs only once it is saved.
   */
  const save = async <K extends SettingName>(
    name: K,
    value: SavedSettings[K],
    after?: () => Promise<void> | void
  ) => {
    try {
      await saveToDisk(name, value);
    } catch (error) {
      logger.error(
        { err: error },
        `[Settings] Failed to save setting: ${String(name)}`
      );
      await showSettingNotSaved("Could not save the setting", messageOf(error));
      return;
    }
    set({ [name]: value } as Pick<SavedSettings, K>);
    try {
      await after?.();
    } catch (error) {
      logger.error(
        { err: error },
        `[Settings] Failed to apply setting: ${String(name)}`
      );
    }
  };

  return {
    ...initialSettings(),
    previewSeasonTheme: null,
    isInitialLoadDone: false,

    setPreviewSeasonTheme: (theme) => set({ previewSeasonTheme: theme }),

    setTimeZone: (timeZone) => save("timeZone", timeZone),
    setSeasonalEffectsEnabled: (enabled) =>
      save("seasonalEffectsEnabled", enabled),
    setTheme: (theme) => save("theme", theme, () => applyTheme(theme)),
    setBgRemovalQuality: (quality) => save("bgRemovalQuality", quality),
    setBgRemovalProvider: (provider) => save("bgRemovalProvider", provider),
    setBgRemovalGeminiEnabled: (enabled) =>
      save("bgRemovalGeminiEnabled", enabled),
    setBgRemovalGeminiModel: (model) => save("bgRemovalGeminiModel", model),
    setBgRemovalGeminiColor: (color) => save("bgRemovalGeminiColor", color),
    setBgRemovalGeminiAutoRemove: (autoRemove) =>
      save("bgRemovalGeminiAutoRemove", autoRemove),
    setAutoCheckForUpdates: (enabled) => save("autoCheckForUpdates", enabled),
    setBetaUpdatesEnabled: (enabled) => save("betaUpdatesEnabled", enabled),
    setPersistTabs: (enabled) => save("persistTabs", enabled),
    setAnalyticsEnabled: (enabled) => save("analyticsEnabled", enabled),
    setLoggingEnabled: (enabled) => save("loggingEnabled", enabled),
    setSemanticSearchEnabled: (enabled) =>
      save("semanticSearchEnabled", enabled),

    setEmbeddingIdleTimeoutSecs: (secs) =>
      save("embeddingIdleTimeoutSecs", secs, async () => {
        // Push the new timeout to the running embedding engine immediately.
        // Only the local engine has models to unload; the Gemini fallback
        // build has no such command registered, so skip it there.
        const { isLocalEmbeddingAvailable } = await import(
          "@/lib/embedding-provider"
        );
        if (await isLocalEmbeddingAvailable()) {
          const { setEmbeddingIdleTimeout } = await import(
            "@/lib/local-embedding"
          );
          await setEmbeddingIdleTimeout(secs);
        }
      }),

    setAcpAgents: (agents) => save("acpAgents", agents),
    setAcpTextGenAgentId: (id) => save("acpTextGenAgentId", id),
    setRememberWindowBounds: (enabled) => save("rememberWindowBounds", enabled),
    setSaveSearchHistory: (enabled) => save("saveSearchHistory", enabled),
    setShowFolderBadges: (enabled) => save("showFolderBadges", enabled),
    setOnboardingCompleted: (completed) =>
      save("onboardingCompleted", completed),
    setSoundsEnabled: (enabled) => save("soundsEnabled", enabled),
    setMcpPort: (port) => save("mcpPort", port),

    setDefaultEditStyleId: (styleId) => save("defaultEditStyleId", styleId),

    // Saved first: the native side starts the bridge only while the saved
    // switch is on, and reads it again at the next launch.
    setMcpBridgeEnabled: (enabled) =>
      save("mcpBridgeEnabled", enabled, async () => {
        // Stopping is the part that must not be skipped, so it gets its own
        // error path instead of sharing the "failed to save" one.
        try {
          const { setBridgeEnabled } = await import("@/lib/mcp-bridge");
          await setBridgeEnabled(enabled);
        } catch (bridgeError) {
          logger.error(
            { err: bridgeError },
            "[Settings] Failed to start or stop the MCP bridge"
          );
        }
      }),

    loadSettings: async () => {
      try {
        logger.info("[Settings] Loading app settings...");
        const store = await load(SETTINGS_STORE_NAME, {
          defaults: {},
          autoSave: false,
        });
        // One round trip for every setting instead of one per key: this runs
        // before the first screen, so a native call per key was all startup
        // delay.
        const all = new Map<string, unknown>(await store.entries<unknown>());
        const loaded = Object.fromEntries(
          SETTING_NAMES.map((name) => [
            name,
            all.get(FIELDS[name].key) ?? FIELDS[name].initial,
          ])
        ) as unknown as SavedSettings;
        // Only a saved `true` opens the bridge port, as on the native side.
        loaded.mcpBridgeEnabled = all.get(FIELDS.mcpBridgeEnabled.key) === true;

        set({ ...loaded, isInitialLoadDone: true });
        applyTheme(loaded.theme);
        await removeRetiredSettings(store, all);

        logger.info("[Settings] App settings loaded successfully");
      } catch (error) {
        logger.error({ err: error }, "[Settings] Failed to load settings");
        set({ isInitialLoadDone: true });
      }
    },
  };
});
