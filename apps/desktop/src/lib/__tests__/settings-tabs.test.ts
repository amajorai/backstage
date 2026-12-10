import { afterEach, describe, expect, test } from "bun:test";
import {
  RELEASE_FEATURES,
  type ReleaseFeatureList,
} from "@/lib/release-features";
import {
  DEFAULT_SETTINGS_TAB,
  readLastSettingsTab,
  SETTINGS_TAB_IDS,
  saveLastSettingsTab,
  settingsTabFor,
  shownSettingsTab,
  visibleSettingsTabs,
} from "@/lib/settings-tabs";

const ALL_IN: ReleaseFeatureList = {
  assistant: true,
  carouselGenerator: true,
  semanticSearch: true,
  mcpBridge: true,
};
const ALL_OUT: ReleaseFeatureList = {
  assistant: false,
  carouselGenerator: false,
  semanticSearch: false,
  mcpBridge: false,
};

const storage = globalThis as { localStorage?: Storage };
const realStorage = storage.localStorage;

const memoryStorage = (): Storage => {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
};

afterEach(() => {
  storage.localStorage = realStorage;
});

describe("settings tabs", () => {
  test("a tab id stands for itself, in any case and with a leading #", () => {
    for (const id of SETTINGS_TAB_IDS) {
      expect(settingsTabFor(id)).toBe(id);
    }
    expect(settingsTabFor(" Storage ")).toBe("storage");
    expect(settingsTabFor("#updates")).toBe("updates");
  });

  test("the old section names open the matching tab", () => {
    expect(settingsTabFor("explore")).toBe("discovery");
    expect(settingsTabFor("backup")).toBe("storage");
    expect(settingsTabFor("mcp")).toBe("mcp-bridge");
    expect(settingsTabFor("update")).toBe("updates");
  });

  test("anything else names no tab", () => {
    expect(settingsTabFor("nope")).toBeUndefined();
    expect(settingsTabFor("")).toBeUndefined();
    expect(settingsTabFor(null)).toBeUndefined();
    expect(settingsTabFor(3)).toBeUndefined();
  });

  test("every tab is offered when every feature ships", () => {
    expect(visibleSettingsTabs(ALL_IN)).toEqual([...SETTINGS_TAB_IDS]);
  });

  test("the bridge tab follows the bridge in the release list", () => {
    const noBridge = visibleSettingsTabs({ ...ALL_IN, mcpBridge: false });
    expect(noBridge).not.toContain("mcp-bridge");
    expect(noBridge).toContain("agent-policy");
    expect(noBridge).toHaveLength(SETTINGS_TAB_IDS.length - 1);
  });

  test("the policy tab stays while the assistant or the bridge ships", () => {
    expect(
      visibleSettingsTabs({ ...ALL_IN, assistant: false, mcpBridge: true })
    ).toContain("agent-policy");
    expect(
      visibleSettingsTabs({ ...ALL_IN, assistant: true, mcpBridge: false })
    ).toContain("agent-policy");
    const neither = visibleSettingsTabs(ALL_OUT);
    expect(neither).not.toContain("agent-policy");
    expect(neither).not.toContain("mcp-bridge");
    expect(neither).toHaveLength(SETTINGS_TAB_IDS.length - 2);
  });

  test("the default is this build's own release list", () => {
    expect(visibleSettingsTabs()).toEqual(
      visibleSettingsTabs(RELEASE_FEATURES)
    );
  });

  test("a tab that is not on offer falls back to General", () => {
    expect(shownSettingsTab("agent-policy", ALL_IN)).toBe("agent-policy");
    expect(shownSettingsTab("agent-policy", ALL_OUT)).toBe(
      DEFAULT_SETTINGS_TAB
    );
    expect(shownSettingsTab("mcp-bridge", ALL_OUT)).toBe(DEFAULT_SETTINGS_TAB);
    expect(shownSettingsTab("privacy", ALL_OUT)).toBe("privacy");
  });

  test("the last tab is remembered", () => {
    storage.localStorage = memoryStorage();
    expect(readLastSettingsTab()).toBe(DEFAULT_SETTINGS_TAB);
    saveLastSettingsTab("privacy");
    expect(readLastSettingsTab()).toBe("privacy");
  });

  test("a damaged or blocked storage gives the first tab", () => {
    const damaged = memoryStorage();
    damaged.setItem("settings-dialog:tab", "gone");
    storage.localStorage = damaged;
    expect(readLastSettingsTab()).toBe(DEFAULT_SETTINGS_TAB);

    storage.localStorage = {
      ...memoryStorage(),
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readLastSettingsTab()).toBe(DEFAULT_SETTINGS_TAB);
    expect(() => saveLastSettingsTab("storage")).not.toThrow();
  });
});
