// The tabs of the Settings dialog: their ids, which ones need experimental
// features, and the last one the user had open. No React and no Tauri, so it
// is unit-tested (`__tests__/settings-tabs.test.ts`).

export const SETTINGS_TAB_IDS = [
  "general",
  "capture",
  "discovery",
  "ai",
  "local-ai",
  "mcp-bridge",
  "agent-policy",
  "storage",
  "privacy",
  "updates",
] as const;

export type SettingsTabId = (typeof SETTINGS_TAB_IDS)[number];

export const DEFAULT_SETTINGS_TAB: SettingsTabId = "general";

/** Tabs whose whole content needs experimental features. */
const EXPERIMENTAL_TABS: ReadonlySet<SettingsTabId> = new Set([
  "mcp-bridge",
  "agent-policy",
]);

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

/** True for a tab that is still marked as experimental. */
export const isExperimentalSettingsTab = (tab: SettingsTabId): boolean =>
  EXPERIMENTAL_TABS.has(tab);

/** The tab a name stands for, or undefined when it names none. */
export const settingsTabFor = (name: unknown): SettingsTabId | undefined => {
  if (typeof name !== "string") {
    return;
  }
  const key = name.trim().toLowerCase().replace(LEADING_HASH, "");
  return isTabId(key) ? key : TAB_ALIASES[key];
};

/** The tabs on offer, in the order of the list. */
export const visibleSettingsTabs = (
  experimentalFeaturesEnabled: boolean
): SettingsTabId[] =>
  SETTINGS_TAB_IDS.filter(
    (tab) => experimentalFeaturesEnabled || !EXPERIMENTAL_TABS.has(tab)
  );

/**
 * The tab to show for a wanted one: itself while it is on offer, else the
 * first tab. A remembered experimental tab falls back once the features are
 * switched off.
 */
export const shownSettingsTab = (
  wanted: SettingsTabId,
  experimentalFeaturesEnabled: boolean
): SettingsTabId =>
  visibleSettingsTabs(experimentalFeaturesEnabled).includes(wanted)
    ? wanted
    : DEFAULT_SETTINGS_TAB;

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
