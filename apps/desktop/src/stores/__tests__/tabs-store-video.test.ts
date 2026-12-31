import { beforeEach, describe, expect, test } from "bun:test";
import { makePageTab } from "@/stores/tab-descriptors";
import type { ThumbnailItem } from "@/stores/use-gallery-store";
import { type TabEntry, useTabsStore } from "@/stores/use-tabs-store";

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

const nameOf = (tab: TabEntry): string =>
  tab.kind === "page" ? tab.page : tab.name;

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

  test("a recording that is open again is not reopened in a second tab (#311)", () => {
    state().closeTab(state().openVideoTab(OTHER));
    state().closeTab(state().openVideoTab(DEMO));
    const again = state().openVideoTab(DEMO);
    expect(state().closedTabs.map(nameOf)).toEqual(["Other"]);
    state().reopenClosedTab();
    state().reopenClosedTab();
    expect(state().tabs.map(nameOf)).toEqual(["gallery", "Demo", "Other"]);
    expect(state().tabs[1]?.id).toBe(again);
  });

  test("nor when it was opened in the background", () => {
    state().closeTab(state().openVideoTab(DEMO));
    state().openVideoTab(DEMO, { background: true });
    expect(state().closedTabs).toEqual([]);
  });

  test("a page that is open again is not reopened either", () => {
    state().closeTab(state().openPageTab("trash"));
    state().openPageTab("trash");
    state().reopenClosedTab();
    expect(state().tabs.map(nameOf)).toEqual(["gallery", "trash"]);
  });

  test("the library that takes the place of the last closed tab is not offered twice", () => {
    state().closeTab("home");
    expect(state().tabs.map(nameOf)).toEqual(["gallery"]);
    expect(state().closedTabs).toEqual([]);
  });

  test("an image can still be open twice", () => {
    const image = { id: "img1", name: "Photo" } as ThumbnailItem;
    state().closeTab(state().openTab(image));
    state().openTab(image);
    state().reopenClosedTab();
    expect(state().tabs.map(nameOf)).toEqual(["gallery", "Photo", "Photo"]);
  });
});
