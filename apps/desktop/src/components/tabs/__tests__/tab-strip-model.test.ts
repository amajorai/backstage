import { describe, expect, test } from "bun:test";
import {
  dropIndex,
  landingLeft,
  moveKey,
  type StripUnit,
  splitKey,
  stripSegments,
  unitShifts,
} from "@/components/tabs/tab-strip-model";
import { makePageTab } from "@/stores/tab-descriptors";
import type { SplitGroup } from "@/stores/tab-splits";

const a = makePageTab("a", "gallery");
const b = makePageTab("b", "explore");
const c = makePageTab("c", "settings");
const d = makePageTab("d", "trash");

const leaf = (tabId: string) => ({ type: "leaf" as const, tabId });

/** A split of `c` (right) and `b` (left) shown side by side. */
const split: SplitGroup = {
  id: "s1",
  root: {
    type: "branch",
    orientation: "columns",
    children: [leaf("b"), leaf("c")],
    sizes: [0.5, 0.5],
  },
};

describe("stripSegments", () => {
  test("tabs outside a split are pieces of their own", () => {
    expect(stripSegments([a, b], [])).toEqual([
      { kind: "tab", key: "a", tab: a },
      { kind: "tab", key: "b", tab: b },
    ]);
  });

  test("a split becomes one piece at its first tab, its tabs in pane order", () => {
    const segments = stripSegments([a, c, b, d], [split]);
    expect(segments.map((s) => s.key)).toEqual(["a", "split:s1", "d"]);
    const piece = segments[1];
    expect(piece?.kind).toBe("split");
    if (piece?.kind === "split") {
      expect(piece.split).toBe(split);
      expect(piece.tabs.map((t) => t.id)).toEqual(["b", "c"]);
    }
  });

  test("a split leaf whose tab is gone is left out of the piece", () => {
    const segments = stripSegments([b, a], [split]);
    const piece = segments[0];
    expect(piece?.kind === "split" && piece.tabs.map((t) => t.id)).toEqual([
      "b",
    ]);
    expect(segments.map((s) => s.key)).toEqual(["split:s1", "a"]);
  });

  test("splitKey names a split piece", () => {
    expect(splitKey("x")).toBe("split:x");
  });
});

/** Three units 100 wide with a gap of 10: lefts 0, 110, 220. */
const units: StripUnit[] = [
  { key: "a", left: 0, width: 100 },
  { key: "b", left: 110, width: 100 },
  { key: "c", left: 220, width: 100 },
];
const GAP = 10;

describe("dropIndex", () => {
  test("counts the other units whose middle is left of the dragged middle", () => {
    expect(dropIndex(units, "a", 50)).toBe(0);
    expect(dropIndex(units, "a", 161)).toBe(1);
    expect(dropIndex(units, "a", 271)).toBe(2);
    expect(dropIndex(units, "c", -500)).toBe(0);
  });

  test("a middle exactly on another middle does not pass it", () => {
    expect(dropIndex(units, "a", 160)).toBe(0);
  });
});

describe("unitShifts", () => {
  test("dragging right slides the passed units left by width plus gap", () => {
    expect(unitShifts(units, "a", 2, GAP)).toEqual(
      new Map([
        ["b", -110],
        ["c", -110],
      ])
    );
  });

  test("dragging left slides the passed units right", () => {
    expect(unitShifts(units, "c", 0, GAP)).toEqual(
      new Map([
        ["a", 110],
        ["b", 110],
      ])
    );
  });

  test("no move or an unknown unit shifts nothing", () => {
    expect(unitShifts(units, "b", 1, GAP).size).toBe(0);
    expect(unitShifts(units, "zz", 0, GAP).size).toBe(0);
  });

  test("the dragged unit's own width is used, not the passed unit's", () => {
    const wide: StripUnit[] = [
      { key: "w", left: 0, width: 300 },
      { key: "n", left: 310, width: 50 },
    ];
    expect(unitShifts(wide, "w", 1, GAP)).toEqual(new Map([["n", -310]]));
  });
});

describe("moveKey", () => {
  test("moves a key to its new place among the others", () => {
    expect(moveKey(["a", "b", "c"], "a", 2)).toEqual(["b", "c", "a"]);
    expect(moveKey(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
    expect(moveKey(["a", "b", "c"], "b", 1)).toEqual(["a", "b", "c"]);
  });

  test("an index outside the list is clamped", () => {
    expect(moveKey(["a", "b", "c"], "b", 99)).toEqual(["a", "c", "b"]);
    expect(moveKey(["a", "b", "c"], "b", -3)).toEqual(["b", "a", "c"]);
  });
});

describe("landingLeft", () => {
  test("the dragged unit lands after the units now before it", () => {
    expect(landingLeft(units, "a", 0, GAP)).toBe(0);
    expect(landingLeft(units, "a", 2, GAP)).toBe(220);
    expect(landingLeft(units, "c", 0, GAP)).toBe(0);
    expect(landingLeft(units, "c", 1, GAP)).toBe(110);
  });

  test("the strip's own start is kept when it does not begin at 0", () => {
    const shifted = units.map((u) => ({ ...u, left: u.left + 40 }));
    expect(landingLeft(shifted, "a", 1, GAP)).toBe(150);
  });

  test("an unknown unit lands at 0", () => {
    expect(landingLeft(units, "zz", 1, GAP)).toBe(0);
  });
});
