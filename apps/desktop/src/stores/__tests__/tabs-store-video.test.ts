import { beforeEach, describe, expect, test } from "bun:test";
import { makePageTab } from "@/stores/tab-descriptors";
import { useTabsStore } from "@/stores/use-tabs-store";

const DEMO = { projectId: "rec1", projectDir: "/rec/rec1", name: "Demo" };
const OTHER = { projectId: "rec2", projectDir: "/rec/rec2", name: "Other" };

const reset = (): void => {
  const home = makePageTab("home", "gallery");
  useTabsStore.setState({
    tabs: [home],
    activeTabId: home.id,
    closedTabs: [],
    // Persistence needs Tauri; these tests cover the in-memory rules only.
    savePersistedTabs: async () => undefined,
  });
};

const state = () => useTabsStore.getState();

describe("video tabs in the tab store", () => {
  beforeEach(reset);

  test("opening a recording adds one tab and focuses it", () => {
    const id = state().openVideoTab(DEMO);
    expect(state().activeTabId).toBe(id);
    expect(state().tabs.map((tab) => tab.kind)).toEqual(["page", "video"]);
  });

  test("opening the same recording again focuses its tab instead of a copy", () => {
    const first = state().openVideoTab(DEMO);
    state().setActiveTab("home");
    const again = state().openVideoTab(DEMO);
    expect(again).toBe(first);
    expect(state().activeTabId).toBe(first);
    expect(state().tabs).toHaveLength(2);
  });

  test("a background open keeps the current tab in front", () => {
    state().openVideoTab(DEMO, { background: true });
    expect(state().activeTabId).toBe("home");
    expect(state().tabs).toHaveLength(2);
  });

  test("a rename follows only that recording's tab", () => {
    state().openVideoTab(DEMO);
    state().openVideoTab(OTHER);
    state().updateVideoTabName("rec1", "Renamed");
    const names = state().tabs.map((tab) =>
      tab.kind === "video" ? tab.name : tab.kind
    );
    expect(names).toEqual(["page", "Renamed", "Other"]);
  });

  test("closing a trashed recording also forgets it for Reopen closed tab", () => {
    const keep = state().openVideoTab(OTHER);
    state().openVideoTab(DEMO);
    state().closeVideoTabs("rec1");
    expect(state().tabs.some((tab) => tab.id === keep)).toBe(true);
    expect(
      state().tabs.some(
        (tab) => tab.kind === "video" && tab.projectId === "rec1"
      )
    ).toBe(false);
    expect(
      state().closedTabs.some(
        (tab) => tab.kind === "video" && tab.projectId === "rec1"
      )
    ).toBe(false);
  });

  test("a closed video tab can be reopened with a new id", () => {
    const id = state().openVideoTab(DEMO);
    state().closeTab(id);
    expect(state().activeTabId).toBe("home");
    state().reopenClosedTab();
    const reopened = state().tabs.find((tab) => tab.kind === "video");
    expect(reopened).toMatchObject({ projectId: "rec1", name: "Demo" });
    expect(reopened?.id).not.toBe(id);
  });
});
