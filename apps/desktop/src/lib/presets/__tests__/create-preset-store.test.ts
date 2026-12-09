import { beforeEach, describe, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { createPresetStore, PRESETS_STORE_FILE, PresetsReadOnlyError } =
  await import("@/lib/presets/create-preset-store");

interface Box {
  size: number;
}

const NOW = new Date("2026-12-09T10:00:00.000Z");

const SEED = {
  id: "seed",
  name: "Starter",
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
  value: { size: 1 },
};

/** A fresh store, as a new app run would create it. */
const boxes = (key = "boxes") =>
  createPresetStore<Box>({
    key,
    label: "Boxes",
    schemaVersion: 1,
    migrations: {},
    sanitize: (value) =>
      typeof (value as Box | null)?.size === "number"
        ? { size: (value as Box).size }
        : null,
    seed: () => [SEED],
    now: () => NOW,
  });

const onDisk = (key = "boxes") =>
  fake.storeFiles.get(PRESETS_STORE_FILE)?.get(key) as
    | { schemaVersion: number; presets: { name: string }[] }
    | undefined;

beforeEach(() => {
  fake.reset();
});

describe("createPresetStore", () => {
  test("a first run lists the seed without writing anything", async () => {
    const store = boxes();
    await store.getState().load();
    expect(store.getState()).toMatchObject({
      loaded: true,
      lock: null,
      presets: [SEED],
    });
    expect(onDisk()).toBeUndefined();
  });

  test("changes are written and survive a restart", async () => {
    const store = boxes();
    const added = await store.getState().add("Big box", { size: 3 });
    await store.getState().rename(SEED.id, "First");
    const previous = await store.getState().replaceValue(added.id, { size: 4 });
    expect(previous?.value).toEqual({ size: 3 });
    expect(onDisk()?.schemaVersion).toBe(1);
    expect(onDisk()?.presets.map((preset) => preset.name)).toEqual([
      "First",
      "Big box",
    ]);

    fake.restart();
    const again = boxes();
    await again.getState().load();
    expect(again.getState().presets.map((preset) => preset.value)).toEqual([
      { size: 1 },
      { size: 4 },
    ]);

    const removed = await again.getState().remove(SEED.id);
    expect(removed?.name).toBe("First");
    fake.restart();
    const third = boxes();
    await third.getState().load();
    expect(third.getState().presets.map((preset) => preset.name)).toEqual([
      "Big box",
    ]);
  });

  test("kinds share the file without touching each other", async () => {
    await boxes("a").getState().add("In a", { size: 1 });
    await boxes("b").getState().add("In b", { size: 2 });
    expect(onDisk("a")?.presets.map((preset) => preset.name)).toEqual([
      "Starter",
      "In a",
    ]);
    expect(onDisk("b")?.presets.map((preset) => preset.name)).toEqual([
      "Starter",
      "In b",
    ]);
  });

  test("damaged data starts empty and is replaced on the next change", async () => {
    fake.storeFiles.set(PRESETS_STORE_FILE, new Map([["boxes", "garbage"]]));
    const store = boxes();
    await store.getState().load();
    expect(store.getState().presets).toEqual([]);
    expect(store.getState().lock).toBeNull();
    await store.getState().add("Fresh", { size: 2 });
    expect(onDisk()?.presets.map((preset) => preset.name)).toEqual(["Fresh"]);
  });

  test("data from a newer version can be used but is never written", async () => {
    const newer = {
      schemaVersion: 5,
      presets: [{ ...SEED, id: "n", name: "From the future" }],
    };
    fake.storeFiles.set(PRESETS_STORE_FILE, new Map([["boxes", newer]]));
    const store = boxes();
    await store.getState().load();
    expect(store.getState().lock).toBe("newer");
    expect(store.getState().presets[0].name).toBe("From the future");
    await expect(store.getState().add("Mine", { size: 1 })).rejects.toThrow(
      PresetsReadOnlyError
    );
    await expect(store.getState().remove("n")).rejects.toThrow(
      PresetsReadOnlyError
    );
    expect(onDisk()).toEqual(newer);
  });

  test("a file that cannot be read locks the list instead of replacing it", async () => {
    fake.storeFiles.set(
      PRESETS_STORE_FILE,
      new Map([["boxes", { schemaVersion: 1, presets: [SEED] }]])
    );
    fake.storeFault = (operation) => {
      if (operation === "get") {
        throw new Error("disk error");
      }
    };
    const store = boxes();
    await store.getState().load();
    expect(store.getState()).toMatchObject({ lock: "unreadable", presets: [] });
    fake.storeFault = null;
    await expect(store.getState().add("Mine", { size: 1 })).rejects.toThrow(
      PresetsReadOnlyError
    );
    expect(onDisk()?.presets).toEqual([SEED]);
  });

  test("a failed write puts the list back and rejects", async () => {
    const store = boxes();
    await store.getState().load();
    fake.storeFault = (operation) => {
      if (operation === "save") {
        throw new Error("disk full");
      }
    };
    await expect(store.getState().add("Lost", { size: 1 })).rejects.toThrow(
      "disk full"
    );
    expect(store.getState().presets).toEqual([SEED]);
    fake.storeFault = null;
    await store.getState().add("Kept", { size: 2 });
    expect(onDisk()?.presets.map((preset) => preset.name)).toEqual([
      "Starter",
      "Kept",
    ]);
  });

  test("changes to a missing preset do nothing", async () => {
    const store = boxes();
    expect(await store.getState().remove("missing")).toBeNull();
    expect(
      await store.getState().replaceValue("missing", { size: 1 })
    ).toBeNull();
    expect(onDisk()).toBeUndefined();
  });

  test("load runs once, however often it is called", async () => {
    let reads = 0;
    fake.storeFault = (operation) => {
      if (operation === "get") {
        reads += 1;
      }
    };
    const store = boxes();
    await Promise.all([store.getState().load(), store.getState().load()]);
    await store.getState().load();
    fake.storeFault = null;
    expect(reads).toBe(1);
  });
});
