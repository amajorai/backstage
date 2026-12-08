import { afterEach, describe, expect, test } from "bun:test";
import { useSettingsDialogStore } from "@/stores/use-settings-dialog-store";

const blank = useSettingsDialogStore.getState();

afterEach(() => {
  useSettingsDialogStore.setState(blank, true);
});

describe("settings dialog store", () => {
  const settings = () => useSettingsDialogStore.getState();

  test("opens on the tab that was open last", () => {
    settings().setTab("privacy");
    settings().closeSettings();
    settings().openSettings();
    expect(settings()).toMatchObject({ open: true, tab: "privacy" });
  });

  test("a link to a section opens its tab, by id or by its old name", () => {
    settings().openSettings("storage");
    expect(settings()).toMatchObject({ open: true, tab: "storage" });
    settings().openSettings("explore");
    expect(settings().tab).toBe("discovery");
  });

  test("an unknown section keeps the tab and still opens", () => {
    settings().setTab("updates");
    settings().openSettings("nowhere");
    expect(settings()).toMatchObject({ open: true, tab: "updates" });
  });

  test("closing keeps the tab for the next time", () => {
    settings().openSettings("ai");
    settings().closeSettings();
    expect(settings()).toMatchObject({ open: false, tab: "ai" });
  });
});
