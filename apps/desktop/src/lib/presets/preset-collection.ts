// A saved list of named presets of one kind (video layouts, caption styles,
// text styles), as stored on disk:
//   { schemaVersion, presets: [{ id, name, createdAt, updatedAt, value }] }
//
// Pure: reading is migration-safe (a damaged entry is dropped, damaged or
// missing data never throws, data from a newer app is read but never written
// back), and every change returns a new list. Unit-tested.

import {
  isPlainObject,
  type PlainObject,
  readString,
} from "@/lib/presets/sanitize-fields";

export interface Preset<T> {
  id: string;
  name: string;
  /** ISO times. */
  createdAt: string;
  updatedAt: string;
  value: T;
}

export interface PresetCollectionFile<T> {
  schemaVersion: number;
  presets: Preset<T>[];
}

type Versioned = { schemaVersion: number } & PlainObject;
export type PresetMigration = (data: Versioned) => Versioned;

export interface PresetKindSpec<T> {
  /** Version written now. */
  schemaVersion: number;
  /** `from version` to the step that lifts data one version up. */
  migrations: Record<number, PresetMigration>;
  /** The value of one preset in its limits, or null when it cannot be used. */
  sanitize: (value: unknown) => T | null;
  /** Starting presets for a first run (nothing stored yet). */
  seed: () => Preset<T>[];
}

/**
 * - `empty`: nothing stored yet, the list is the seed.
 * - `ok`: read (and migrated when older).
 * - `newer`: written by a newer app; usable, but must not be written back.
 * - `damaged`: not a preset list; starts empty and is replaced on the next change.
 * - `unmigratable`: a migration failed; empty, and must not be written back
 *   (a fixed app version can still read the data).
 */
export type PresetCollectionStatus =
  | "empty"
  | "ok"
  | "newer"
  | "damaged"
  | "unmigratable";

export interface ParsedPresetCollection<T> {
  presets: Preset<T>[];
  status: PresetCollectionStatus;
}

export const MAX_PRESET_NAME_LENGTH = 60;

/** The name a preset is stored under: trimmed, one line, not too long. */
export const cleanPresetName = (name: string, fallback: string): string => {
  const cleaned = name
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_PRESET_NAME_LENGTH);
  return cleaned || fallback;
};

/** "Layout 3" when "Layout 1" and "Layout 2" are taken. */
export const nextPresetName = (
  presets: readonly Preset<unknown>[],
  base: string
): string => {
  const taken = new Set(presets.map((preset) => preset.name));
  let index = presets.length + 1;
  while (taken.has(`${base} ${index}`)) {
    index += 1;
  }
  return `${base} ${index}`;
};

/**
 * Runs the migrations from the stored version up. Null when one throws or
 * does not move the version forward (which would loop for ever).
 */
const runMigrations = (
  data: Versioned,
  migrations: Record<number, PresetMigration>
): Versioned | null => {
  let current = data;
  while (current.schemaVersion in migrations) {
    let next: Versioned;
    try {
      next = migrations[current.schemaVersion](current);
    } catch {
      return null;
    }
    if (
      !(isPlainObject(next) && typeof next.schemaVersion === "number") ||
      next.schemaVersion <= current.schemaVersion
    ) {
      return null;
    }
    current = next;
  }
  return current;
};

const readEntry = <T>(
  entry: unknown,
  sanitize: (value: unknown) => T | null
): Preset<T> | null => {
  if (!isPlainObject(entry)) {
    return null;
  }
  const id = readString(entry.id, "");
  const value = sanitize(entry.value);
  if (!id || value === null) {
    return null;
  }
  const createdAt = readString(entry.createdAt, new Date(0).toISOString());
  return {
    id,
    name: cleanPresetName(readString(entry.name, ""), "Untitled preset"),
    createdAt,
    updatedAt: readString(entry.updatedAt, createdAt),
    value,
  };
};

const readEntries = <T>(
  list: unknown,
  sanitize: (value: unknown) => T | null
): Preset<T>[] => {
  if (!Array.isArray(list)) {
    return [];
  }
  const seen = new Set<string>();
  const presets: Preset<T>[] = [];
  for (const entry of list) {
    const preset = readEntry(entry, sanitize);
    if (preset && !seen.has(preset.id)) {
      seen.add(preset.id);
      presets.push(preset);
    }
  }
  return presets;
};

/** Reads stored data of one preset kind. Never throws. */
export const parsePresetCollection = <T>(
  raw: unknown,
  spec: PresetKindSpec<T>
): ParsedPresetCollection<T> => {
  if (raw === undefined || raw === null) {
    return { presets: spec.seed(), status: "empty" };
  }
  if (!(isPlainObject(raw) && typeof raw.schemaVersion === "number")) {
    return { presets: [], status: "damaged" };
  }
  const data = raw as Versioned;
  if (data.schemaVersion > spec.schemaVersion) {
    // The entries keep their meaning across versions (new fields are only
    // ever added), so what this version understands is still usable.
    return {
      presets: readEntries(data.presets, spec.sanitize),
      status: "newer",
    };
  }
  const migrated = runMigrations(data, spec.migrations);
  if (!migrated) {
    return { presets: [], status: "unmigratable" };
  }
  return {
    presets: readEntries(migrated.presets, spec.sanitize),
    status: "ok",
  };
};

/** What is written to disk for a list of presets. */
export const serializePresetCollection = <T>(
  presets: readonly Preset<T>[],
  schemaVersion: number
): PresetCollectionFile<T> => ({ schemaVersion, presets: [...presets] });

export const createPreset = <T>(
  name: string,
  value: T,
  now: Date,
  id: string = crypto.randomUUID()
): Preset<T> => {
  const at = now.toISOString();
  return {
    id,
    name: cleanPresetName(name, "Untitled preset"),
    createdAt: at,
    updatedAt: at,
    value,
  };
};

export const renamePreset = <T>(
  presets: readonly Preset<T>[],
  id: string,
  name: string,
  now: Date
): Preset<T>[] =>
  presets.map((preset) =>
    preset.id === id
      ? {
          ...preset,
          name: cleanPresetName(name, preset.name),
          updatedAt: now.toISOString(),
        }
      : preset
  );

export const replacePresetValue = <T>(
  presets: readonly Preset<T>[],
  id: string,
  value: T,
  now: Date
): Preset<T>[] =>
  presets.map((preset) =>
    preset.id === id
      ? { ...preset, value, updatedAt: now.toISOString() }
      : preset
  );

export const removePreset = <T>(
  presets: readonly Preset<T>[],
  id: string
): Preset<T>[] => presets.filter((preset) => preset.id !== id);
