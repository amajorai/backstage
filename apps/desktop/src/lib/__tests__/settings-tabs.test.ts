import { afterEach, describe, expect, test } from "bun:test";
import {
  DEFAULT_SETTINGS_TAB,
  isExperimentalSettingsTab,
  readLastSettingsTab,
  SETTINGS_TAB_IDS,
  saveLastSettingsTab,
  settingsTabFor,
  shownSettingsTab,
  visibleSettingsTabs,
} from "@/lib/settings-tabs";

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

  test("the bridge and policy tabs are offered with experimental features only", () => {
    expect(visibleSettingsTabs(true)).toEqual([...SETTINGS_TAB_IDS]);
    const plain = visibleSettingsTabs(false);
    expect(plain).not.toContain("mcp-bridge");
    expect(plain).not.toContain("agent-policy");
    expect(plain).toHaveLength(SETTINGS_TAB_IDS.length - 2);
    expect(isExperimentalSettingsTab("mcp-bridge")).toBe(true);
    expect(isExperimentalSettingsTab("ai")).toBe(false);
  });

  test("a tab that is not on offer falls back to the first one", () => {
    expect(shownSettingsTab("agent-policy", true)).toBe("agent-policy");
    expect(shownSettingsTab("agent-policy", false)).toBe(DEFAULT_SETTINGS_TAB);
    expect(shownSettingsTab("privacy", false)).toBe("privacy");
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
