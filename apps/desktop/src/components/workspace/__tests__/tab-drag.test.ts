import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  currentPaneRects,
  dropOnPane,
  paneDropTargetAt,
  useTabDragStore,
  workspaceElement,
} from "@/components/workspace/tab-drag";
import { FULL_PANE_RECT } from "@/lib/split-layout";
import { makePageTab } from "@/stores/tab-descriptors";
import type { SplitGroup } from "@/stores/tab-splits";
import { type TabEntry, useTabsStore } from "@/stores/use-tabs-store";

const home = makePageTab("home", "gallery");
const explore = makePageTab("explore", "explore");
const settings = makePageTab("settings", "settings");

/** `home` on the left half and `explore` on the right half. */
const sideBySide: SplitGroup = {
  id: "s1",
  root: {
    type: "branch",
    orientation: "columns",
    children: [
      { type: "leaf", tabId: "home" },
      { type: "leaf", tabId: "explore" },
    ],
    sizes: [0.5, 0.5],
  },
};

const reset = (
  tabs: TabEntry[],
  activeTabId: string | null,
  splits: SplitGroup[] = []
) => {
  useTabsStore.setState({
    tabs,
    activeTabId,
    closedTabs: [],
    splits,
    previousActiveTabId: null,
    // Persistence needs Tauri; these tests cover the drop rules only.
    savePersistedTabs: async () => undefined,
  });
};

/** The workspace sits 200 px from the left and 40 px from the top. */
const WORKSPACE = { left: 200, top: 40, width: 1000, height: 600 };

beforeEach(() => {
  workspaceElement.current = {
    getBoundingClientRect: () => WORKSPACE,
  } as unknown as HTMLElement;
});

afterEach(() => {
  workspaceElement.current = null;
  useTabDragStore.getState().end();
});

/** A window position from a workspace position. */
const at = (x: number, y: number): [number, number] => [
  WORKSPACE.left + x,
  WORKSPACE.top + y,
];

describe("useTabDragStore", () => {
  test("begin, move and end track one drag", () => {
    const drag = useTabDragStore.getState();
    drag.begin("home", 10, 20);
    expect(useTabDragStore.getState()).toMatchObject({
      draggingId: "home",
      overWorkspace: false,
      x: 10,
      y: 20,
    });
    drag.move(30, 400, true);
    expect(useTabDragStore.getState()).toMatchObject({
      x: 30,
      y: 400,
      overWorkspace: true,
    });
    drag.end();
    expect(useTabDragStore.getState()).toMatchObject({
      draggingId: null,
      overWorkspace: false,
    });
  });
});

describe("currentPaneRects", () => {
  test("a tab on its own fills the workspace", () => {
    reset([home, explore], "home");
    expect(currentPaneRects()).toEqual(new Map([["home", FULL_PANE_RECT]]));
  });

  test("a split gives each of its tabs a pane", () => {
    reset([home, explore], "explore", [sideBySide]);
    expect([...currentPaneRects().keys()]).toEqual(["home", "explore"]);
  });

  test("no active tab, no panes", () => {
    reset([], null);
    expect(currentPaneRects().size).toBe(0);
  });
});

describe("paneDropTargetAt", () => {
  test("near a pane's right edge, the tab would take the right half", () => {
    reset([home, settings], "home");
    expect(paneDropTargetAt("settings", ...at(980, 300))).toEqual({
      tabId: "home",
      zone: "right",
      preview: { left: 500, top: 0, width: 500, height: 600 },
    });
  });

  test("near the top edge, the upper half", () => {
    reset([home, settings], "home");
    expect(paneDropTargetAt("settings", ...at(500, 10))).toMatchObject({
      zone: "up",
      preview: { left: 0, top: 0, width: 1000, height: 300 },
    });
  });

  test("the middle of a lone pane is not a swap: the nearest edge wins", () => {
    reset([home, settings], "home");
    const target = paneDropTargetAt("settings", ...at(480, 300));
    expect(target?.zone).toBe("left");
  });

  test("the middle of another pane of the same split swaps them", () => {
    reset([home, explore], "home", [sideBySide]);
    expect(paneDropTargetAt("home", ...at(750, 300))).toMatchObject({
      tabId: "explore",
      zone: "center",
    });
  });

  test("over the dragged tab's own pane there is nothing to drop on", () => {
    reset([home, explore], "home", [sideBySide]);
    expect(paneDropTargetAt("home", ...at(250, 300))).toBeNull();
  });

  test("outside the workspace, or before it is laid out, nothing", () => {
    reset([home, settings], "home");
    expect(paneDropTargetAt("settings", ...at(-1, 300))).toBeNull();
    expect(paneDropTargetAt("settings", ...at(500, 601))).toBeNull();
    workspaceElement.current = null;
    expect(paneDropTargetAt("settings", ...at(500, 300))).toBeNull();
  });
});

describe("dropOnPane", () => {
  test("an edge drop starts a split with the dropped tab", () => {
    reset([home, settings], "home");
    const target = paneDropTargetAt("settings", ...at(980, 300));
    expect(target && dropOnPane("settings", target)).toBe(true);
    const { splits, activeTabId } = useTabsStore.getState();
    expect(splits).toHaveLength(1);
    expect(activeTabId).toBe("settings");
  });

  test("a centre drop swaps the two panes", () => {
    reset([home, explore], "home", [sideBySide]);
    const target = paneDropTargetAt("home", ...at(750, 300));
    expect(target && dropOnPane("home", target)).toBe(true);
    const root = useTabsStore.getState().splits[0]?.root;
    expect(root?.children).toEqual([
      { type: "leaf", tabId: "explore" },
      { type: "leaf", tabId: "home" },
    ]);
  });

  test("an edge drop the store refuses reports no change", () => {
    reset([home], "home");
    expect(
      dropOnPane("home", {
        tabId: "home",
        zone: "left",
        preview: { left: 0, top: 0, width: 1, height: 1 },
      })
    ).toBe(false);
  });
});
