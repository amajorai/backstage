// One kind of saved presets as an app-wide store: read once from the user's
// `presets.json` (tauri plugin-store, beside `settings.json`), shared by every
// open project, written after each change. See `preset-collection.ts` for
// the stored shape and how it is read.

import { load } from "@tauri-apps/plugin-store";
import { create, type StoreApi, type UseBoundStore } from "zustand";
import { logger } from "@/lib/logger";
import {
  createPreset,
  type Preset,
  type PresetCollectionStatus,
  type PresetKindSpec,
  parsePresetCollection,
  removePreset,
  renamePreset,
  replacePresetValue,
  serializePresetCollection,
} from "@/lib/presets/preset-collection";

export const PRESETS_STORE_FILE = "presets.json";

/** Why a kind of presets cannot be changed right now. */
export type PresetsLock = "newer" | "unreadable";

const LOCK_MESSAGES: Record<PresetsLock, string> = {
  newer:
    "These presets were saved by a newer version of Backstage. Update the app to change them.",
  unreadable:
    "Your saved presets could not be read, so they are not changed. Restart Backstage to try again.",
};

const LOCK_BY_STATUS: Partial<Record<PresetCollectionStatus, PresetsLock>> = {
  newer: "newer",
  unmigratable: "unreadable",
};

export class PresetsReadOnlyError extends Error {
  readonly lock: PresetsLock;

  constructor(lock: PresetsLock) {
    super(LOCK_MESSAGES[lock]);
    this.name = "PresetsReadOnlyError";
    this.lock = lock;
  }
}

export interface PresetStoreState<T> {
  presets: Preset<T>[];
  loaded: boolean;
  /**
   * Set when the list must not be written: saved by a newer app version
   * (usable here, never written back), or the file could not be read (so a
   * write would replace presets this run never saw).
   */
  lock: PresetsLock | null;
  load: () => Promise<void>;
  add: (name: string, value: T) => Promise<Preset<T>>;
  rename: (id: string, name: string) => Promise<void>;
  /** Puts a new value in the preset; returns the preset as it was before. */
  replaceValue: (id: string, value: T) => Promise<Preset<T> | null>;
  /** Returns the removed preset. */
  remove: (id: string) => Promise<Preset<T> | null>;
}

export type PresetStore<T> = UseBoundStore<StoreApi<PresetStoreState<T>>>;

export interface PresetStoreOptions<T> extends PresetKindSpec<T> {
  /** Key inside `presets.json`. */
  key: string;
  /** Used in log lines. */
  label: string;
  /** Clock for timestamps; tests pass a fixed one. */
  now?: () => Date;
}

const openFile = () =>
  load(PRESETS_STORE_FILE, { defaults: {}, autoSave: false });

export const createPresetStore = <T>(
  options: PresetStoreOptions<T>
): PresetStore<T> => {
  const now = options.now ?? (() => new Date());
  let loading: Promise<void> | null = null;
  // Writes run one after another, so the file always ends with the last list.
  let writes: Promise<void> = Promise.resolve();

  const write = (presets: readonly Preset<T>[]): Promise<void> => {
    const run = writes.then(async () => {
      const file = await openFile();
      await file.set(
        options.key,
        serializePresetCollection(presets, options.schemaVersion)
      );
      await file.save();
    });
    writes = run.catch(() => undefined);
    return run;
  };

  return create<PresetStoreState<T>>()((set, get) => {
    /** Applies a change in memory, writes it, and puts the old list back if the write fails. */
    const change = async (
      next: (presets: Preset<T>[]) => Preset<T>[]
    ): Promise<void> => {
      await get().load();
      const { lock } = get();
      if (lock) {
        throw new PresetsReadOnlyError(lock);
      }
      const before = get().presets;
      const after = next(before);
      set({ presets: after });
      try {
        await write(after);
      } catch (error) {
        logger.error({ err: error }, `[${options.label}] Could not save`);
        set({ presets: before });
        throw error;
      }
    };

    return {
      presets: [],
      loaded: false,
      lock: null,

      load: () => {
        if (get().loaded) {
          return Promise.resolve();
        }
        loading ??= (async () => {
          let raw: unknown;
          try {
            raw = await (await openFile()).get<unknown>(options.key);
          } catch (error) {
            logger.error({ err: error }, `[${options.label}] Could not read`);
            set({ presets: [], lock: "unreadable", loaded: true });
            return;
          }
          const parsed = parsePresetCollection(raw, options);
          if (parsed.status === "damaged") {
            logger.warn(`[${options.label}] Stored presets are damaged`);
          }
          if (parsed.status === "unmigratable") {
            logger.error(
              `[${options.label}] Stored presets could not be migrated`
            );
          }
          set({
            presets: parsed.presets,
            lock: LOCK_BY_STATUS[parsed.status] ?? null,
            loaded: true,
          });
        })().finally(() => {
          loading = null;
        });
        return loading;
      },

      add: async (name, value) => {
        const preset = createPreset(name, value, now());
        await change((presets) => [...presets, preset]);
        return preset;
      },

      rename: (id, name) =>
        change((presets) => renamePreset(presets, id, name, now())),

      replaceValue: async (id, value) => {
        await get().load();
        const previous = get().presets.find((preset) => preset.id === id);
        if (!previous) {
          return null;
        }
        await change((presets) =>
          replacePresetValue(presets, id, value, now())
        );
        return previous;
      },

      remove: async (id) => {
        await get().load();
        const previous = get().presets.find((preset) => preset.id === id);
        if (!previous) {
          return null;
        }
        await change((presets) => removePreset(presets, id));
        return previous;
      },
    };
  });
};
