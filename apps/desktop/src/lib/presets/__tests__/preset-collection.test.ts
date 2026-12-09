import { describe, expect, test } from "bun:test";
import {
  cleanPresetName,
  createPreset,
  MAX_PRESET_NAME_LENGTH,
  nextPresetName,
  type Preset,
  type PresetKindSpec,
  parsePresetCollection,
  removePreset,
  renamePreset,
  replacePresetValue,
  serializePresetCollection,
} from "@/lib/presets/preset-collection";

interface Box {
  size: number;
}

const NOW = new Date("2026-12-09T10:00:00.000Z");
const LATER = new Date("2026-12-09T11:00:00.000Z");

const box = (id: string, size: number, name = id): Preset<Box> => ({
  id,
  name,
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
  value: { size },
});

const spec = (overrides: Partial<PresetKindSpec<Box>> = {}) => ({
  schemaVersion: 2,
  migrations: {
    // Version 1 stored the size as `width`.
    1: (data: { schemaVersion: number } & Record<string, unknown>) => ({
      ...data,
      schemaVersion: 2,
      presets: (data.presets as Record<string, unknown>[]).map((entry) => ({
        ...entry,
        value: { size: (entry.value as { width: number }).width },
      })),
    }),
  },
  sanitize: (value: unknown): Box | null =>
    typeof value === "object" &&
    value !== null &&
    typeof (value as Box).size === "number"
      ? { size: (value as Box).size }
      : null,
  seed: () => [box("seed", 1, "Starter")],
  ...overrides,
});

describe("parsePresetCollection", () => {
  test("nothing stored gives the seed", () => {
    expect(parsePresetCollection(undefined, spec())).toEqual({
      presets: [box("seed", 1, "Starter")],
      status: "empty",
    });
    expect(parsePresetCollection(null, spec()).status).toBe("empty");
  });

  test("data that is not a list of presets is damaged and empty", () => {
    for (const raw of [
      "text",
      3,
      [],
      { presets: [] },
      { schemaVersion: "2" },
    ]) {
      expect(parsePresetCollection(raw, spec())).toEqual({
        presets: [],
        status: "damaged",
      });
    }
  });

  test("reads the current version and drops entries it cannot use", () => {
    const raw = {
      schemaVersion: 2,
      presets: [
        box("a", 2),
        { ...box("b", 3), value: { size: "big" } },
        { ...box("c", 4), id: "" },
        "not an entry",
        { ...box("a", 9), name: "Duplicate id" },
        { id: "d", value: { size: 5 } },
      ],
    };
    const parsed = parsePresetCollection(raw, spec());
    expect(parsed.status).toBe("ok");
    expect(parsed.presets.map((preset) => preset.id)).toEqual(["a", "d"]);
    expect(parsed.presets[0].value).toEqual({ size: 2 });
    // Missing fields get safe values.
    expect(parsed.presets[1]).toEqual({
      id: "d",
      name: "Untitled preset",
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      value: { size: 5 },
    });
  });

  test("an empty stored list stays empty (no seed)", () => {
    expect(
      parsePresetCollection({ schemaVersion: 2, presets: [] }, spec())
    ).toEqual({ presets: [], status: "ok" });
  });

  test("migrates older data", () => {
    const raw = {
      schemaVersion: 1,
      presets: [{ ...box("old", 0), value: { width: 7 } }],
    };
    const parsed = parsePresetCollection(raw, spec());
    expect(parsed.status).toBe("ok");
    expect(parsed.presets[0].value).toEqual({ size: 7 });
  });

  test("a migration that throws or stalls makes the data unmigratable", () => {
    const raw = { schemaVersion: 1, presets: [] };
    const throwing = spec({
      migrations: {
        1: () => {
          throw new Error("bad");
        },
      },
    });
    const stalling = spec({ migrations: { 1: (data) => data } });
    expect(parsePresetCollection(raw, throwing).status).toBe("unmigratable");
    expect(parsePresetCollection(raw, stalling)).toEqual({
      presets: [],
      status: "unmigratable",
    });
  });

  test("newer data is read as far as this version understands it", () => {
    const raw = {
      schemaVersion: 3,
      presets: [{ ...box("n", 4), value: { size: 4, colour: "red" } }],
    };
    const parsed = parsePresetCollection(raw, spec());
    expect(parsed.status).toBe("newer");
    expect(parsed.presets[0].value).toEqual({ size: 4 });
  });

  test("a stored list round-trips through serialize", () => {
    const presets = [box("a", 1), box("b", 2)];
    const stored = JSON.parse(
      JSON.stringify(serializePresetCollection(presets, 2))
    );
    expect(stored.schemaVersion).toBe(2);
    expect(parsePresetCollection(stored, spec()).presets).toEqual(presets);
  });
});

describe("preset names", () => {
  test("cleanPresetName trims, joins lines and caps the length", () => {
    expect(cleanPresetName("  My\n  layout ", "x")).toBe("My layout");
    expect(cleanPresetName("   ", "Fallback")).toBe("Fallback");
    expect(cleanPresetName("a".repeat(100), "x")).toHaveLength(
      MAX_PRESET_NAME_LENGTH
    );
  });

  test("nextPresetName skips names that are taken", () => {
    expect(nextPresetName([], "Layout")).toBe("Layout 1");
    expect(
      nextPresetName([box("a", 1, "Layout 2"), box("b", 1, "Other")], "Layout")
    ).toBe("Layout 3");
  });
});

describe("list changes", () => {
  test("createPreset stamps the time and cleans the name", () => {
    expect(createPreset(" Wide ", { size: 1 }, NOW, "id-1")).toEqual({
      id: "id-1",
      name: "Wide",
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
      value: { size: 1 },
    });
    expect(createPreset("", { size: 1 }, NOW).id).toHaveLength(36);
  });

  test("rename, replace and remove change only their preset", () => {
    const list = [box("a", 1), box("b", 2)];
    const renamed = renamePreset(list, "b", "Second", LATER);
    expect(renamed[1].name).toBe("Second");
    expect(renamed[1].updatedAt).toBe(LATER.toISOString());
    expect(renamed[0]).toBe(list[0]);
    expect(renamePreset(list, "a", "  ", LATER)[0].name).toBe("a");

    const replaced = replacePresetValue(list, "a", { size: 9 }, LATER);
    expect(replaced[0].value).toEqual({ size: 9 });
    expect(replaced[0].createdAt).toBe(NOW.toISOString());
    expect(list[0].value).toEqual({ size: 1 });

    expect(removePreset(list, "a")).toEqual([box("b", 2)]);
    expect(removePreset(list, "missing")).toEqual(list);
  });
});
