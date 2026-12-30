import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";

installFakeBrowser();
const fake = await installFakeTauri();
const { useAppSettingsStore } = await import("@/stores/use-app-settings-store");
const {
  isBriaAvailable,
  reconcileBriaProvider,
  resetBriaAvailabilityForTests,
} = await import("@/lib/bria-availability");

const initial = useAppSettingsStore.getState();
const savedProvider = () =>
  fake.storeFiles.get("settings.json")?.get("bg_removal_provider");

// The answer is kept for the whole run (it is fixed per build). Each test asks
// anew, and the files after this one do too.
beforeEach(resetBriaAvailabilityForTests);
afterEach(() => {
  resetBriaAvailabilityForTests();
  useAppSettingsStore.setState(initial, true);
  fake.reset();
});

// A release build does not register the BRIA command.
describe("a build without BRIA", () => {
  test("is_bria_available is missing: not available, asked once", async () => {
    expect(await isBriaAvailable()).toBe(false);
    fake.commands.set("is_bria_available", () => true);
    expect(await isBriaAvailable()).toBe(false);
    expect(
      fake.calls.filter((c) => c.command === "is_bria_available")
    ).toHaveLength(1);
  });

  test("a saved BRIA choice falls back to imgly and is saved", async () => {
    useAppSettingsStore.setState({ bgRemovalProvider: "briaai2" });
    expect(await reconcileBriaProvider()).toBe(false);
    expect(useAppSettingsStore.getState().bgRemovalProvider).toBe("imgly");
    expect(savedProvider()).toBe("imgly");
  });

  test("imgly stays as it is, with no write", async () => {
    useAppSettingsStore.setState({ bgRemovalProvider: "imgly" });
    expect(await reconcileBriaProvider()).toBe(false);
    expect(useAppSettingsStore.getState().bgRemovalProvider).toBe("imgly");
    expect(savedProvider()).toBeUndefined();
  });
});
