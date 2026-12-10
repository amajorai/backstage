// The tabs of the Settings dialog: their ids, which ones belong to a feature
// of the release list, and the last one the user had open. No React and no
// Tauri, so it is unit-tested (`__tests__/settings-tabs.test.ts`).

import {
  RELEASE_FEATURES,
  type ReleaseFeature,
  type ReleaseFeatureList,
} from "@/lib/release-features";

export const SETTINGS_TAB_IDS = [
  "discovery",
  "general",
  "ai",
  "capture",
  "local-ai",
  "mcp-bridge",
  "agent-policy",
  "storage",
  "privacy",
  "updates",
] as const;

export type SettingsTabId = (typeof SETTINGS_TAB_IDS)[number];

export const DEFAULT_SETTINGS_TAB: SettingsTabId = "general";

/**
 * Tabs that belong to features of `release-features.ts`. Such a tab is on
 * offer while at least one of its features is in the release. The agent
 * policy governs both the assistant and the agents that come in over the
 * bridge, so it stays while either of them ships.
 */
const TAB_FEATURES: Partial<Record<SettingsTabId, readonly ReleaseFeature[]>> =
  {
    "mcp-bridge": ["mcpBridge"],
    "agent-policy": ["assistant", "mcpBridge"],
  };

/**
 * Names the sections had while Settings was a page, and names other parts of
 * the app use for them. A link to one of these opens the matching tab.
 */
const TAB_ALIASES: Readonly<Record<string, SettingsTabId>> = {
  explore: "discovery",
  youtube: "discovery",
  appearance: "general",
  sound: "general",
  billing: "general",
  license: "general",
  providers: "ai",
  agents: "ai",
  "ai-providers": "ai",
  localai: "local-ai",
  "local-models": "local-ai",
  mcp: "mcp-bridge",
  bridge: "mcp-bridge",
  policy: "agent-policy",
  backup: "storage",
  data: "storage",
  update: "updates",
};

const LAST_TAB_KEY = "settings-dialog:tab";
const LEADING_HASH = /^#/;

const isTabId = (value: string): value is SettingsTabId =>
  (SETTINGS_TAB_IDS as readonly string[]).includes(value);

/** The tab a name stands for, or undefined when it names none. */
export const settingsTabFor = (name: unknown): SettingsTabId | undefined => {
  if (typeof name !== "string") {
    return;
  }
  const key = name.trim().toLowerCase().replace(LEADING_HASH, "");
  return isTabId(key) ? key : TAB_ALIASES[key];
};

const offered = (tab: SettingsTabId, features: ReleaseFeatureList): boolean => {
  const needs = TAB_FEATURES[tab];
  return !needs || needs.some((feature) => features[feature]);
};

/** The tabs on offer in this build, in the order of the list. */
export const visibleSettingsTabs = (
  features: ReleaseFeatureList = RELEASE_FEATURES
): SettingsTabId[] => SETTINGS_TAB_IDS.filter((tab) => offered(tab, features));

/**
 * The tab to show for a wanted one: itself while it is on offer, else
 * General. A remembered tab of a feature this build leaves out falls back.
 */
export const shownSettingsTab = (
  wanted: SettingsTabId,
  features: ReleaseFeatureList = RELEASE_FEATURES
): SettingsTabId => (offered(wanted, features) ? wanted : DEFAULT_SETTINGS_TAB);

/** The tab that was open when Settings was last used. */
export const readLastSettingsTab = (): SettingsTabId => {
  try {
    return (
      settingsTabFor(localStorage.getItem(LAST_TAB_KEY)) ?? DEFAULT_SETTINGS_TAB
    );
  } catch {
    return DEFAULT_SETTINGS_TAB;
  }
};

/** A full or blocked storage only loses the choice for the next start. */
export const saveLastSettingsTab = (tab: SettingsTabId): void => {
  try {
    localStorage.setItem(LAST_TAB_KEY, tab);
  } catch {
    // Not remembered, but still shown.
  }
};
