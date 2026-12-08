import { beforeEach, describe, expect, test } from "bun:test";
import { leafOrder } from "@/lib/split-tree";
import {
  makePageTab,
  makeProjectTab,
  makeVideoTab,
  restoreTabSlots,
} from "@/stores/tab-descriptors";
import {
  describeSplits,
  findSplit,
  restoreSplits,
  visibleTabIds,
} from "@/stores/tab-splits";
import { type TabEntry, useTabsStore } from "@/stores/use-tabs-store";

const home = makePageTab("home", "gallery");
const explore = makePageTab("explore", "explore");
const trash = makePageTab("trash", "trash");
const imageA = makeProjectTab("imgA", "thumbA", "Poster");
const imageB = makeProjectTab("imgB", "thumbB", "Banner");
const video = makeVideoTab("vid", {
  projectId: "rec1",
  projectDir: "/rec/rec1",
  name: "Demo",
});

const reset = (tabs: TabEntry[], activeTabId = tabs[0]?.id ?? null): void => {
  useTabsStore.setState({
    tabs,
    activeTabId,
    closedTabs: [],
    splits: [],
    previousActiveTabId: null,
    // Persistence needs Tauri; these tests cover the in-memory rules only.
    savePersistedTabs: async () => undefined,
  });
};

const state = () => useTabsStore.getState();
const strip = (): string[] => state().tabs.map((tab) => tab.id);
const shown = (): string[] =>
  visibleTabIds(state().splits, state().activeTabId);

describe("split views in the tab store", () => {
  beforeEach(() => reset([home, explore, imageA, video, trash]));

  test("a drop on a pane edge starts a split and focuses the dropped tab", () => {
    expect(state().splitPane("vid", "home", "right")).toBe("ok");
    expect(shown()).toEqual(["home", "vid"]);
    expect(state().activeTabId).toBe("vid");
    // The split's tabs sit together in the strip, in pane order.
    expect(strip()).toEqual(["home", "vid", "explore", "imgA", "trash"]);
  });

  test("a drop on the left puts the dropped tab first in the strip too", () => {
    state().splitPane("vid", "explore", "left");
    expect(strip()).toEqual(["home", "vid", "explore", "imgA", "trash"]);
    expect(shown()).toEqual(["vid", "explore"]);
  });

  test("a tab outside the split shows alone; a member shows the split again", () => {
    state().splitPane("vid", "home", "right");
    state().setActiveTab("trash");
    expect(shown()).toEqual(["trash"]);
    state().setActiveTab("home");
    expect(shown()).toEqual(["home", "vid"]);
  });

  test("a third pane nests, and a tab moves from one split to another", () => {
    state().splitPane("vid", "home", "right");
    state().splitPane("explore", "vid", "down");
    expect(shown()).toEqual(["home", "vid", "explore"]);
    state().splitPane("trash", "imgA", "right");
    expect(state().splits).toHaveLength(2);
    // Explore leaves the first split for the second.
    state().splitPane("explore", "imgA", "left");
    expect(state().splits).toHaveLength(2);
    expect(shown()).toEqual(["explore", "imgA", "trash"]);
    state().setActiveTab("home");
    expect(shown()).toEqual(["home", "vid"]);
  });

  test("taking the second-last tab out ends the split", () => {
    state().splitPane("vid", "home", "right");
    state().removeFromSplit("vid");
    expect(state().splits).toHaveLength(0);
    expect(state().tabs).toHaveLength(5);
  });

  test("two images share a split, each in its own pane", () => {
    reset([home, imageA, imageB]);
    expect(state().splitPane("imgB", "imgA", "right")).toBe("ok");
    expect(shown()).toEqual(["imgA", "imgB"]);
    expect(state().activeTabId).toBe("imgB");
    // A page joins the two images as a third pane.
    const split = state().splits[0];
    expect(split && state().addTabToSplit(split.id, "home")).toBe("ok");
    expect(shown()).toEqual(["imgA", "imgB", "home"]);
  });

  test("an image joins a split that already holds an image", () => {
    reset([home, imageA, imageB]);
    state().splitPane("imgA", "home", "right");
    expect(state().splitPane("imgB", "home", "left")).toBe("ok");
    expect(shown()).toEqual(["imgB", "home", "imgA"]);
    expect(state().addTabToSplit(state().splits[0]?.id ?? "", "imgB")).toBe(
      "unchanged"
    );
    // A tab that is not open never joins.
    expect(state().addTabToSplit(state().splits[0]?.id ?? "", "gone")).toBe(
      "unchanged"
    );
  });

  test("closing a pane keeps the rest of the split on screen", () => {
    state().splitPane("vid", "home", "right");
    state().splitPane("explore", "vid", "right");
    state().setActiveTab("vid");
    state().closeTab("vid");
    expect(shown()).toEqual(["home", "explore"]);
    expect(state().activeTabId).toBe("explore");
    state().closeTab("explore");
    expect(state().splits).toHaveLength(0);
    expect(state().activeTabId).toBe("home");
  });

  test("closing the other tabs ends every split", () => {
    state().splitPane("vid", "home", "right");
    state().closeOtherTabs("trash");
    expect(state().splits).toHaveLength(0);
    expect(strip()).toEqual(["trash"]);
  });

  test("panes swap, reorder, turn and even out", () => {
    state().splitPane("vid", "home", "right");
    state().swapSplitPanes("home", "vid");
    expect(strip().slice(0, 2)).toEqual(["vid", "home"]);
    const split = state().splits[0];
    if (!split) {
      throw new Error("no split");
    }
    state().reorderSplitTabs(split.id, ["home", "vid"]);
    expect(strip().slice(0, 2)).toEqual(["home", "vid"]);
    state().setSplitOrientation(split.id, "rows");
    expect(state().splits[0]?.root.orientation).toBe("rows");
    state().setSplitSizes(split.id, [], [3, 1]);
    expect(state().splits[0]?.root.sizes).toEqual([0.75, 0.25]);
    state().equalizeSplit(split.id);
    expect(state().splits[0]?.root.sizes).toEqual([0.5, 0.5]);
  });

  test("a split moves through the strip as one piece", () => {
    state().splitPane("vid", "home", "right");
    state().moveInStrip("home", null);
    expect(strip()).toEqual(["explore", "imgA", "trash", "home", "vid"]);
    state().moveInStrip("trash", "vid");
    expect(strip()).toEqual(["explore", "imgA", "trash", "home", "vid"]);
    state().moveInStrip("vid", "explore");
    expect(strip()).toEqual(["home", "vid", "explore", "imgA", "trash"]);
    // A loose tab never lands inside a split.
    state().reorderTabs(4, 1);
    expect(strip()).toEqual(["home", "vid", "trash", "explore", "imgA"]);
  });

  test("the shortcut splits with the tab used before, then ends the split", () => {
    state().setActiveTab("explore");
    state().setActiveTab("vid");
    expect(state().toggleSplit()).toBe("ok");
    expect(shown()).toEqual(["vid", "explore"]);
    expect(state().activeTabId).toBe("vid");
    state().toggleSplit();
    expect(state().splits).toHaveLength(0);
  });

  test("switching tabs leaves every image tab as it is", () => {
    reset([home, imageA, imageB]);
    state().setActiveTab("imgA");
    state().setActiveTab("imgB");
    state().setActiveTab("home");
    // Each image keeps its own live editor, so nothing rests in a snapshot.
    for (const tab of state().tabs) {
      expect(tab.kind === "project" ? tab.snapshot : null).toBeNull();
    }
  });
});

describe("splits on disk", () => {
  test("a split survives a restart by tab position", () => {
    reset([home, explore, video, trash]);
    state().splitPane("vid", "home", "right");
    state().splitPane("trash", "vid", "down");
    const written = JSON.parse(
      JSON.stringify(describeSplits(state().tabs, state().splits))
    );
    let next = 0;
    const slots = restoreTabSlots(
      [
        { kind: "page", page: "gallery" },
        {
          kind: "video",
          projectId: "rec1",
          projectDir: "/rec/rec1",
          name: "x",
        },
        { kind: "page", page: "trash" },
        { kind: "page", page: "explore" },
      ],
      {
        thumbnailName: () => undefined,
        createId: () => {
          next += 1;
          return `t${next}`;
        },
      }
    );
    const restored = restoreSplits(written, slots, () => "s1");
    expect(restored).toHaveLength(1);
    expect(leafOrder(restored[0]?.root ?? never())).toEqual(["t1", "t2", "t3"]);
  });

  test("a split saved with a Settings tab comes back without that pane", () => {
    // Settings was a tab before it became a dialog. Positions: home 0,
    // video 1, Settings 2, explore 3. The split held the first three.
    const written = [
      {
        root: {
          type: "branch",
          orientation: "columns",
          sizes: [0.5, 0.5],
          children: [
            { type: "leaf", tabId: "0" },
            {
              type: "branch",
              orientation: "rows",
              sizes: [0.5, 0.5],
              children: [
                { type: "leaf", tabId: "1" },
                { type: "leaf", tabId: "2" },
              ],
            },
          ],
        },
      },
    ];
    let next = 0;
    const slots = restoreTabSlots(
      [
        { kind: "page", page: "gallery" },
        {
          kind: "video",
          projectId: "rec1",
          projectDir: "/rec/rec1",
          name: "x",
        },
        { kind: "page", page: "settings" },
        { kind: "page", page: "explore" },
      ],
      {
        thumbnailName: () => undefined,
        createId: () => {
          next += 1;
          return `t${next}`;
        },
      }
    );
    expect(slots[2]).toBeNull();
    const restored = restoreSplits(written, slots, () => "s1");
    expect(restored).toHaveLength(1);
    expect(leafOrder(restored[0]?.root ?? never())).toEqual(["t1", "t2"]);
  });

  test("a split of two images survives a restart", () => {
    reset([home, imageA, imageB]);
    state().splitPane("imgB", "imgA", "down");
    const written = JSON.parse(
      JSON.stringify(describeSplits(state().tabs, state().splits))
    );
    const restored = restoreSplits(written, [home, imageA, imageB], () => "s1");
    expect(restored).toHaveLength(1);
    expect(leafOrder(restored[0]?.root ?? never())).toEqual(["imgA", "imgB"]);
    expect(restored[0]?.root.orientation).toBe("rows");
  });

  test("a tab that is gone leaves the split, and a lone tab is no split", () => {
    reset([home, explore, video]);
    state().splitPane("vid", "home", "right");
    state().splitPane("explore", "vid", "right");
    const written = JSON.parse(
      JSON.stringify(describeSplits(state().tabs, state().splits))
    );
    const two = restoreSplits(written, [home, null, explore], () => "s1");
    expect(leafOrder(two[0]?.root ?? never())).toEqual(["home", "explore"]);
    expect(restoreSplits(written, [home, null, null], () => "s1")).toEqual([]);
    expect(restoreSplits("damaged", [home], () => "s1")).toEqual([]);
    expect(restoreSplits([{ root: 5 }, null], [home], () => "s1")).toEqual([]);
  });

  test("findSplit knows the split of a tab", () => {
    reset([home, explore, video]);
    state().splitPane("vid", "home", "right");
    expect(findSplit(state().splits, "vid")).toBeDefined();
    expect(findSplit(state().splits, "explore")).toBeUndefined();
    expect(findSplit(state().splits, null)).toBeUndefined();
  });
});

function never(): never {
  throw new Error("missing split");
}
