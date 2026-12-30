// The strip on disk, when the setting to restore tabs is on.
import { load } from "@tauri-apps/plugin-store";
import { logger } from "@/lib/logger";
import {
  describeTab,
  type PersistedTabDescriptor,
  restoreTabSlots,
} from "@/stores/tab-descriptors";
import { describeSplits, restoreSplits } from "@/stores/tab-splits";
import type { TabsStoreContext } from "@/stores/tabs-store/shared";
import type { TabEntry, TabsState } from "@/stores/use-tabs-store";

const TABS_STORE_NAME = "settings.json";
const PERSISTED_TABS_KEY = "persisted_open_tabs";
const PERSISTED_SPLITS_KEY = "persisted_tab_splits";
const PERSISTED_ACTIVE_KEY = "persisted_active_tab";

type Actions = Pick<TabsState, "savePersistedTabs" | "restorePersistedTabs">;

export const createPersistenceActions = ({
  commit,
  get,
}: TabsStoreContext): Actions => ({
  savePersistedTabs: async () => {
    try {
      const { useAppSettingsStore } = await import(
        "@/stores/use-app-settings-store"
      );
      if (!useAppSettingsStore.getState().persistTabs) {
        return;
      }
      const { tabs, splits, activeTabId } = get();
      const descriptors: PersistedTabDescriptor[] = tabs.map(describeTab);
      const store = await load(TABS_STORE_NAME, {
        autoSave: true,
        defaults: {},
      });
      await store.set(PERSISTED_TABS_KEY, descriptors);
      await store.set(PERSISTED_SPLITS_KEY, describeSplits(tabs, splits));
      await store.set(
        PERSISTED_ACTIVE_KEY,
        tabs.findIndex((t) => t.id === activeTabId)
      );
      await store.save();
    } catch (error) {
      logger.error({ err: error }, "[Tabs] Failed to persist tabs");
    }
  },

  restorePersistedTabs: async () => {
    try {
      const { useAppSettingsStore } = await import(
        "@/stores/use-app-settings-store"
      );
      if (!useAppSettingsStore.getState().persistTabs) {
        return;
      }

      const store = await load(TABS_STORE_NAME, {
        autoSave: false,
        defaults: {},
      });
      const raw = await store.get<unknown>(PERSISTED_TABS_KEY);
      if (!Array.isArray(raw) || raw.length === 0) {
        return;
      }
      const rawSplits = await store.get<unknown>(PERSISTED_SPLITS_KEY);
      const rawActive = await store.get<unknown>(PERSISTED_ACTIVE_KEY);

      const { useGalleryStore } = await import("@/stores/use-gallery-store");
      const { thumbnails } = useGalleryStore.getState();
      const { useRecordingsStore } = await import(
        "@/stores/use-recordings-store"
      );
      const recordings = useRecordingsStore.getState();

      const slots = restoreTabSlots(raw, {
        thumbnailName: (id) => thumbnails.find((t) => t.id === id)?.name,
        // Before the library has loaded every recording is kept: the
        // editor itself says so when one is gone.
        hasRecording: (projectId) =>
          !recordings.isLoaded || recordings.isActive(projectId),
        createId: () => crypto.randomUUID(),
      });
      const restored = slots.filter((tab): tab is TabEntry => tab !== null);

      if (restored.length > 0) {
        const wasActive =
          typeof rawActive === "number" ? slots[rawActive] : undefined;
        commit({
          tabs: restored,
          splits: restoreSplits(rawSplits, slots, () => crypto.randomUUID()),
          activeTabId: (wasActive ?? restored[0]).id,
        });
      }
    } catch (error) {
      logger.error({ err: error }, "[Tabs] Failed to restore tabs");
    }
  },
});
