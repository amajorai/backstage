import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";

// A setting that cannot be saved shows a toast (settings-not-saved.test.ts).
// The toast library adds its CSS when it loads if a document exists, so it
// loads before the browser fakes.
const { toast } = await import("@yusufceng1z/ding-react");
const showError = toast.error;
toast.error = () => "toast-1";
afterAll(() => {
  toast.error = showError;
});

// The settings module reads the OS colour scheme while it loads, so the
// browser fakes go in before it is imported.
const browser = installFakeBrowser();
const fake = await installFakeTauri();
const { useAppSettingsStore } = await import("@/stores/use-app-settings-store");

const SETTINGS = "settings.json";
const initial = useAppSettingsStore.getState();
const store = () => useAppSettingsStore.getState();
const onDisk = () => fake.storeFiles.get(SETTINGS) ?? new Map();
const isDark = () => browser.htmlClasses.has("dark");
const cache = browser.storage;

afterEach(() => {
  useAppSettingsStore.setState(initial, true);
  fake.reset();
  browser.reset();
});

type State = ReturnType<typeof useAppSettingsStore.getState>;

/** Each setter, the key it writes on disk (never rename one), and a value. */
const SETTERS: [keyof State, keyof State, string, unknown][] = [
  ["setTimeZone", "timeZone", "time_zone", "Asia/Tokyo"],
  [
    "setSeasonalEffectsEnabled",
    "seasonalEffectsEnabled",
    "seasonal_effects_enabled",
    false,
  ],
  ["setTheme", "theme", "app_theme", "light"],
  ["setBgRemovalQuality", "bgRemovalQuality", "bg_removal_quality", "best"],
  [
    "setBgRemovalProvider",
    "bgRemovalProvider",
    "bg_removal_provider",
    "briaai2",
  ],
  [
    "setBgRemovalGeminiEnabled",
    "bgRemovalGeminiEnabled",
    "bg_removal_gemini_enabled",
    true,
  ],
  [
    "setBgRemovalGeminiModel",
    "bgRemovalGeminiModel",
    "bg_removal_gemini_model",
    "gemini-x",
  ],
  [
    "setBgRemovalGeminiColor",
    "bgRemovalGeminiColor",
    "bg_removal_gemini_color",
    "#ff00ff",
  ],
  [
    "setBgRemovalGeminiAutoRemove",
    "bgRemovalGeminiAutoRemove",
    "bg_removal_gemini_auto_remove",
    false,
  ],
  [
    "setAutoCheckForUpdates",
    "autoCheckForUpdates",
    "auto_check_for_updates",
    false,
  ],
  ["setBetaUpdatesEnabled", "betaUpdatesEnabled", "beta_updates_enabled", true],
  ["setPersistTabs", "persistTabs", "persist_tabs", true],
  ["setAnalyticsEnabled", "analyticsEnabled", "analytics_enabled", false],
  ["setLoggingEnabled", "loggingEnabled", "logging_enabled", false],
  [
    "setSemanticSearchEnabled",
    "semanticSearchEnabled",
    "semantic_search_enabled",
    true,
  ],
  [
    "setEmbeddingIdleTimeoutSecs",
    "embeddingIdleTimeoutSecs",
    "embedding_idle_timeout_secs",
    60,
  ],
  [
    "setAcpAgents",
    "acpAgents",
    "acp_agents",
    [
      {
        id: "a",
        name: "Agent",
        command: "agent",
        args: ["--x"],
        envVars: [{ key: "K", value: "V" }],
      },
    ],
  ],
  ["setAcpTextGenAgentId", "acpTextGenAgentId", "acp_text_gen_agent_id", "a"],
  [
    "setRememberWindowBounds",
    "rememberWindowBounds",
    "remember_window_bounds",
    true,
  ],
  ["setSaveSearchHistory", "saveSearchHistory", "save_search_history", false],
  ["setShowFolderBadges", "showFolderBadges", "show_folder_badges", false],
  [
    "setOnboardingCompleted",
    "onboardingCompleted",
    "onboarding_completed",
    true,
  ],
  ["setSoundsEnabled", "soundsEnabled", "sounds_enabled", false],
  ["setMcpPort", "mcpPort", "mcp_port", 40_000],
  ["setMcpBridgeEnabled", "mcpBridgeEnabled", "mcp_bridge_enabled", true],
  [
    "setDefaultEditStyleId",
    "defaultEditStyleId",
    "default_edit_style_id",
    "style-1",
  ],
];

const DEFAULTS: Partial<State> = {
  timeZone: "auto",
  seasonalEffectsEnabled: true,
  theme: "dark",
  bgRemovalQuality: "balanced",
  bgRemovalProvider: "imgly",
  bgRemovalGeminiEnabled: false,
  bgRemovalGeminiModel: "gemini-2.5-flash-image",
  bgRemovalGeminiColor: "#00ff00",
  bgRemovalGeminiAutoRemove: true,
  autoCheckForUpdates: true,
  betaUpdatesEnabled: false,
  persistTabs: false,
  analyticsEnabled: true,
  loggingEnabled: true,
  semanticSearchEnabled: false,
  embeddingIdleTimeoutSecs: 300,
  acpAgents: [],
  acpTextGenAgentId: null,
  rememberWindowBounds: false,
  saveSearchHistory: true,
  showFolderBadges: true,
  onboardingCompleted: false,
  soundsEnabled: true,
  mcpPort: 37_842,
  mcpBridgeEnabled: false,
  defaultEditStyleId: null,
};

const callSetter = (name: keyof State, value: unknown) =>
  (store()[name] as (v: unknown) => Promise<void>)(value);

/** Answers the commands some setters send to the native side. */
const answerNativeCommands = () => {
  fake.commands.set("local_embeddings_available", () => false);
  fake.commands.set("mcp_bridge_set_enabled", (args) => ({
    state: args.enabled ? "running" : "stopped",
    port: 37_842,
    error: null,
    tokenPersisted: true,
  }));
};

describe("loadSettings", () => {
  test("a first start uses the defaults and paints the dark theme", async () => {
    await store().loadSettings();
    expect(store()).toMatchObject({ ...DEFAULTS, isInitialLoadDone: true });
    expect(isDark()).toBe(true);
    expect(cache.get("backstage:theme")).toBe("dark");
  });

  test("every stored setting is read back under its own key", async () => {
    fake.storeFiles.set(
      SETTINGS,
      new Map(SETTERS.map(([, , key, value]) => [key, value]))
    );
    await store().loadSettings();
    const expected = Object.fromEntries(
      SETTERS.map(([, field, , value]) => [field, value])
    );
    expect(store()).toMatchObject(expected);
    expect(isDark()).toBe(false);
  });

  test("an unreadable settings file still finishes loading with the defaults", async () => {
    fake.storeFiles.set(SETTINGS, new Map([["app_theme", "light"]]));
    fake.storeFault = (operation) => {
      if (operation === "entries") {
        throw new Error("corrupt settings.json");
      }
    };
    await store().loadSettings();
    expect(store()).toMatchObject({ ...DEFAULTS, isInitialLoadDone: true });
  });
});

describe("setters", () => {
  for (const [setter, field, key, value] of SETTERS) {
    test(`${String(setter)} saves "${key}" and survives a restart`, async () => {
      answerNativeCommands();
      await callSetter(setter, value);
      expect(store()[field]).toEqual(value as never);
      expect(onDisk().get(key)).toEqual(value);

      fake.restart();
      useAppSettingsStore.setState(initial, true);
      await store().loadSettings();
      expect(store()[field]).toEqual(value as never);
    });
  }

  test("a setting that cannot be saved keeps its old value", async () => {
    fake.storeFault = (operation) => {
      if (operation === "save") {
        throw new Error("disk full");
      }
    };
    await store().setPersistTabs(true);
    await store().setTheme("light");
    expect(store().persistTabs).toBe(false);
    expect(store().theme).toBe("dark");
  });

  test("other settings in the file are kept when one changes", async () => {
    answerNativeCommands();
    await store().setMcpPort(41_000);
    await store().setSoundsEnabled(false);
    expect(Object.fromEntries(onDisk())).toEqual({
      mcp_port: 41_000,
      sounds_enabled: false,
    });
  });

  test("the season preview is not saved", () => {
    store().setPreviewSeasonTheme("winter" as never);
    expect(store().previewSeasonTheme).toBe("winter" as never);
    expect(fake.storeFiles.has(SETTINGS)).toBe(false);
  });
});

describe("theme", () => {
  test("light and dark switch the class on the page and are cached for the next start", async () => {
    await store().setTheme("light");
    expect(isDark()).toBe(false);
    expect(cache.get("backstage:theme")).toBe("light");
    await store().setTheme("dark");
    expect(isDark()).toBe(true);
  });

  test("system follows the OS scheme, also when it changes later", async () => {
    browser.systemDark = true;
    await store().setTheme("system");
    expect(isDark()).toBe(true);
    browser.setSystemDark(false);
    expect(isDark()).toBe(false);
    browser.setSystemDark(true);
    expect(isDark()).toBe(true);
  });

  test("an OS scheme change does nothing while a fixed theme is chosen", async () => {
    await store().setTheme("light");
    browser.setSystemDark(true);
    expect(isDark()).toBe(false);
  });

  test("the theme applies even when the cache cannot be written", async () => {
    browser.storageThrows = true;
    await store().setTheme("light");
    expect(isDark()).toBe(false);
    expect(store().theme).toBe("light");
  });
});

describe("retired settings", () => {
  const OLD_SWITCH = "experimental_features_enabled";

  test("the old experimental switch is ignored and removed from disk on load", async () => {
    fake.storeFiles.set(
      SETTINGS,
      new Map<string, unknown>([
        [OLD_SWITCH, true],
        ["sounds_enabled", false],
      ])
    );
    await store().loadSettings();
    expect(store()).toMatchObject({
      soundsEnabled: false,
      mcpBridgeEnabled: false,
      isInitialLoadDone: true,
    });
    expect(OLD_SWITCH in store()).toBe(false);
    expect("experimentalFeaturesEnabled" in store()).toBe(false);
    expect(onDisk().has(OLD_SWITCH)).toBe(false);
    expect(onDisk().get("sounds_enabled")).toBe(false);
  });

  test("an old install with the switch on does not get the bridge on", async () => {
    fake.storeFiles.set(SETTINGS, new Map([[OLD_SWITCH, true]]));
    await store().loadSettings();
    expect(store().mcpBridgeEnabled).toBe(false);
    expect(onDisk().has("mcp_bridge_enabled")).toBe(false);
  });

  test("a file without retired keys is not written on load", async () => {
    fake.storeFiles.set(SETTINGS, new Map([["sounds_enabled", false]]));
    fake.storeFault = (operation) => {
      if (operation === "save" || operation === "delete") {
        throw new Error("load must not write");
      }
    };
    await store().loadSettings();
    expect(store().soundsEnabled).toBe(false);
  });

  test("a failed clean-up still loads every setting and is tried again next start", async () => {
    fake.storeFiles.set(
      SETTINGS,
      new Map<string, unknown>([
        [OLD_SWITCH, true],
        ["app_theme", "light"],
      ])
    );
    fake.storeFault = (operation) => {
      if (operation === "save") {
        throw new Error("disk full");
      }
    };
    await store().loadSettings();
    expect(store()).toMatchObject({ theme: "light", isInitialLoadDone: true });
    expect(onDisk().get(OLD_SWITCH)).toBe(true);

    fake.storeFault = null;
    fake.restart();
    useAppSettingsStore.setState(initial, true);
    await store().loadSettings();
    expect(onDisk().has(OLD_SWITCH)).toBe(false);
  });
});

describe("MCP bridge switch", () => {
  const bridgeCalls = () =>
    fake.calls
      .filter((call) => call.command === "mcp_bridge_set_enabled")
      .map((call) => call.args.enabled);

  test("it is off on a first start and loading never starts the bridge", async () => {
    await store().loadSettings();
    expect(store().mcpBridgeEnabled).toBe(false);
    expect(bridgeCalls()).toEqual([]);
  });

  test("only a saved true counts as on", async () => {
    fake.storeFiles.set(SETTINGS, new Map([["mcp_bridge_enabled", "yes"]]));
    await store().loadSettings();
    expect(store().mcpBridgeEnabled).toBe(false);
  });

  test("turning it on and off saves first, then starts and stops the bridge", async () => {
    answerNativeCommands();
    const seenOnDisk: unknown[] = [];
    fake.commands.set("mcp_bridge_set_enabled", (args) => {
      seenOnDisk.push(onDisk().get("mcp_bridge_enabled"));
      return {
        state: args.enabled ? "running" : "stopped",
        port: 37_842,
        error: null,
        tokenPersisted: true,
      };
    });
    await store().setMcpBridgeEnabled(true);
    await store().setMcpBridgeEnabled(false);
    expect(bridgeCalls()).toEqual([true, false]);
    expect(seenOnDisk).toEqual([true, false]);
  });

  test("a switch that cannot be saved does not start the bridge", async () => {
    answerNativeCommands();
    fake.storeFault = (operation) => {
      if (operation === "save") {
        throw new Error("disk full");
      }
    };
    await store().setMcpBridgeEnabled(true);
    expect(store().mcpBridgeEnabled).toBe(false);
    expect(bridgeCalls()).toEqual([]);
  });

  test("a bridge that fails to stop does not undo the saved setting", async () => {
    fake.commands.set("mcp_bridge_set_enabled", () => {
      throw new Error("port in use");
    });
    await store().setMcpBridgeEnabled(true);
    expect(store().mcpBridgeEnabled).toBe(true);
    expect(onDisk().get("mcp_bridge_enabled")).toBe(true);
  });
});
