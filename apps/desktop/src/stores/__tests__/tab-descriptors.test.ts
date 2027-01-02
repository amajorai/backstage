import { describe, expect, test } from "bun:test";
import {
  describeTab,
  findVideoTab,
  makePageTab,
  makeProjectTab,
  makeVideoTab,
  type RestoreTabsContext,
  restoreTabs,
  tabLabel,
} from "@/stores/tab-descriptors";
import type { PageId, TabEntry } from "@/stores/use-tabs-store";

const LABELS: Record<PageId, string> = {
  gallery: "Home",
  "ai-generate": "Generate",
  "ai-projects": "Sessions",
  styles: "Styles",
  trash: "Trash",
  settings: "Settings",
  explore: "Discovery",
  "my-channel": "My Channel",
  archive: "Archive",
};

const context = (
  patch: Partial<RestoreTabsContext> = {}
): RestoreTabsContext => {
  let next = 0;
  return {
    thumbnailName: (id) => (id === "img1" ? "Cover art" : undefined),
    createId: () => {
      next += 1;
      return `t${next}`;
    },
    ...patch,
  };
};

const VIDEO = {
  projectId: "rec1",
  projectDir: "C:\\rec\\rec1",
  name: "Demo",
};

describe("describeTab and restoreTabs", () => {
  test("every tab kind survives a round trip through JSON", () => {
    const tabs: TabEntry[] = [
      makePageTab("a", "gallery"),
      makeProjectTab("b", "img1", "Cover art"),
      makeVideoTab("c", VIDEO),
    ];
    const written = JSON.parse(JSON.stringify(tabs.map(describeTab)));
    const restored = restoreTabs(written, context());
    expect(restored.map(describeTab)).toEqual(tabs.map(describeTab));
    // Fresh ids, never the ones on disk.
    expect(restored.map((tab) => tab.id)).toEqual(["t1", "t2", "t3"]);
  });

  test("a restored project tab starts without a snapshot", () => {
    const [tab] = restoreTabs(
      [{ kind: "project", thumbnailId: "img1" }],
      context()
    );
    expect(tab).toMatchObject({ kind: "project", snapshot: null });
  });

  test("reads the legacy list of bare thumbnail ids", () => {
    const restored = restoreTabs(["img1", "deleted"], context());
    expect(restored).toHaveLength(1);
    expect(restored[0]).toMatchObject({ kind: "project", name: "Cover art" });
  });

  test("skips damaged, unknown and stale entries", () => {
    const restored = restoreTabs(
      [
        null,
        42,
        { kind: "nope" },
        { kind: "page" },
        { kind: "project", thumbnailId: "" },
        { kind: "video", projectId: "x" },
        { kind: "video", projectId: "trashed", projectDir: "C:\\rec\\t" },
        { kind: "page", page: "trash" },
      ],
      context({ hasRecording: (id) => id !== "trashed" })
    );
    expect(restored.map(describeTab)).toEqual([
      { kind: "page", page: "trash" },
    ]);
  });

  test("a Settings tab written by an older version is not restored", () => {
    // Settings was a page tab up to 2.0.5; it is a dialog now.
    const restored = restoreTabs(
      [
        { kind: "page", page: "gallery" },
        { kind: "page", page: "settings" },
        { kind: "page", page: "explore" },
      ],
      context()
    );
    expect(restored.map(describeTab)).toEqual([
      { kind: "page", page: "gallery" },
      { kind: "page", page: "explore" },
    ]);
  });

  test("never restores the same recording twice and names a nameless one", () => {
    const restored = restoreTabs(
      [
        { kind: "video", projectId: "rec1", projectDir: "C:\\rec\\rec1" },
        { kind: "video", ...VIDEO },
      ],
      context()
    );
    expect(restored).toHaveLength(1);
    expect(restored[0]).toMatchObject({ kind: "video", name: "Recording" });
  });

  test("anything but an array restores nothing", () => {
    expect(restoreTabs({ kind: "page", page: "gallery" }, context())).toEqual(
      []
    );
    expect(restoreTabs(undefined, context())).toEqual([]);
  });
});

describe("findVideoTab and tabLabel", () => {
  test("finds the tab of a recording and labels every kind", () => {
    const tabs: TabEntry[] = [
      makePageTab("a", "trash"),
      makeProjectTab("b", "img1", "Cover art"),
      makeVideoTab("c", VIDEO),
    ];
    expect(findVideoTab(tabs, "rec1")?.id).toBe("c");
    expect(findVideoTab(tabs, "img1")).toBeUndefined();
    expect(tabs.map((tab) => tabLabel(tab, LABELS))).toEqual([
      "Trash",
      "Cover art",
      "Demo",
    ]);
  });
});
