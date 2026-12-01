import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { runMigrations } = await import("@/lib/migration");

const OLD_KEY = "youtube.pub:clipboard:v1";
const NEW_KEY = "backstage:clipboard:v1";

const values = new Map<string, string>();
const fakeLocalStorage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => {
    values.set(key, value);
  },
  removeItem: (key: string) => {
    values.delete(key);
  },
};
const globals = globalThis as Record<string, unknown>;
const savedLocalStorage = globals.localStorage;
beforeAll(() => {
  globals.localStorage = fakeLocalStorage;
});
afterAll(() => {
  globals.localStorage = savedLocalStorage;
});
afterEach(() => {
  values.clear();
  fake.reset();
});

test("moves the clipboard from the old key to the new one and asks Rust to move app data", async () => {
  fake.commands.set("migrate_app_data", () => true);
  values.set(OLD_KEY, '{"layers":[1]}');
  await runMigrations();
  expect(values.get(NEW_KEY)).toBe('{"layers":[1]}');
  expect(values.has(OLD_KEY)).toBe(false);
  expect(fake.calls.map((call) => call.command)).toEqual(["migrate_app_data"]);
});

test("an empty old clipboard does not overwrite the new one", async () => {
  fake.commands.set("migrate_app_data", () => false);
  values.set(NEW_KEY, "current");
  await runMigrations();
  expect(values.get(NEW_KEY)).toBe("current");
});

test("a failing app data migration does not stop startup or the clipboard move", async () => {
  fake.commands.set("migrate_app_data", () => {
    throw new Error("access denied");
  });
  values.set(OLD_KEY, "clip");
  await expect(runMigrations()).resolves.toBe(undefined);
  expect(values.get(NEW_KEY)).toBe("clip");
  expect(values.has(OLD_KEY)).toBe(false);
});

test("unavailable storage does not stop startup", async () => {
  fake.commands.set("migrate_app_data", () => false);
  globals.localStorage = {
    getItem: () => {
      throw new Error("SecurityError");
    },
  };
  try {
    await expect(runMigrations()).resolves.toBe(undefined);
  } finally {
    globals.localStorage = fakeLocalStorage;
  }
});
