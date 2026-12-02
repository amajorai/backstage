import { describe, expect, test } from "bun:test";
import {
  computeSplitLayout,
  MIN_PANE_FRACTION,
  paneRectPixels,
  resizeAtDivider,
  zoneAtPoint,
  zonePreview,
} from "@/lib/split-layout";
import {
  equalizeNode,
  insertLeaf,
  isEqualized,
  leafOrder,
  makeBranch,
  makeLeaf,
  normalizeNode,
  parseSplitNode,
  reassignLeaves,
  removeLeaf,
  type SplitBranch,
  type SplitNode,
  setSizesAt,
  swapLeaves,
} from "@/lib/split-tree";

const pair = (first: string, second: string): SplitBranch =>
  makeBranch("columns", [makeLeaf(first), makeLeaf(second)]);

const asBranch = (node: SplitNode | null): SplitBranch => {
  if (node?.type !== "branch") {
    throw new Error("expected a branch");
  }
  return node;
};

const sum = (sizes: number[]): number =>
  sizes.reduce((total, size) => total + size, 0);

describe("split tree", () => {
  test("a drop on the same axis adds a sibling that takes half of the target", () => {
    const root = asBranch(insertLeaf(pair("a", "b"), "b", "c", "right"));
    expect(leafOrder(root)).toEqual(["a", "b", "c"]);
    expect(root.children).toHaveLength(3);
    expect(root.sizes[0]).toBeCloseTo(0.5);
    expect(root.sizes[1]).toBeCloseTo(0.25);
    expect(root.sizes[2]).toBeCloseTo(0.25);
  });

  test("a drop across the axis nests a pair in place of the target", () => {
    const root = asBranch(insertLeaf(pair("a", "b"), "b", "c", "down"));
    expect(leafOrder(root)).toEqual(["a", "b", "c"]);
    const nested = asBranch(root.children[1] ?? null);
    expect(nested.orientation).toBe("rows");
    expect(leafOrder(nested)).toEqual(["b", "c"]);
  });

  test("left and up put the new pane first", () => {
    expect(leafOrder(insertLeaf(pair("a", "b"), "a", "c", "left"))).toEqual([
      "c",
      "a",
      "b",
    ]);
    expect(leafOrder(insertLeaf(pair("a", "b"), "a", "c", "up"))).toEqual([
      "c",
      "a",
      "b",
    ]);
  });

  test("an unknown target changes nothing", () => {
    const root = pair("a", "b");
    expect(insertLeaf(root, "zz", "c", "right")).toEqual(root);
  });

  test("removing a pane gives its space to the rest and unwraps a lone child", () => {
    const three = asBranch(insertLeaf(pair("a", "b"), "b", "c", "down"));
    const two = asBranch(removeLeaf(three, "c"));
    expect(leafOrder(two)).toEqual(["a", "b"]);
    expect(two.children.every((child) => child.type === "leaf")).toBe(true);
    expect(sum(two.sizes)).toBeCloseTo(1);
    expect(removeLeaf(two, "a")).toEqual(makeLeaf("b"));
    expect(removeLeaf(makeLeaf("a"), "a")).toBeNull();
  });

  test("a child branch with its parent's orientation is folded in", () => {
    const nested = makeBranch(
      "columns",
      [makeLeaf("a"), makeBranch("columns", [makeLeaf("b"), makeLeaf("c")])],
      [0.5, 0.5]
    );
    const flat = asBranch(normalizeNode(nested));
    expect(flat.children).toHaveLength(3);
    expect(flat.sizes[0]).toBeCloseTo(0.5);
    expect(flat.sizes[1]).toBeCloseTo(0.25);
  });

  test("a swap trades tabs and keeps the shape and sizes", () => {
    const root = makeBranch(
      "columns",
      [makeLeaf("a"), makeLeaf("b")],
      [0.7, 0.3]
    );
    const swapped = asBranch(swapLeaves(root, "a", "b"));
    expect(leafOrder(swapped)).toEqual(["b", "a"]);
    expect(swapped.sizes).toEqual([0.7, 0.3]);
  });

  test("a new reading order keeps the pane shapes", () => {
    const three = asBranch(insertLeaf(pair("a", "b"), "b", "c", "down"));
    const moved = asBranch(reassignLeaves(three, ["c", "a", "b"]));
    expect(leafOrder(moved)).toEqual(["c", "a", "b"]);
    expect(asBranch(moved.children[1] ?? null).orientation).toBe("rows");
    // Not the same tabs: left alone.
    expect(reassignLeaves(three, ["a", "b", "x"])).toBe(three);
    expect(reassignLeaves(three, ["a", "a", "b"])).toBe(three);
  });

  test("sizes are set by path and always sum to 1", () => {
    const three = asBranch(insertLeaf(pair("a", "b"), "b", "c", "down"));
    const resized = asBranch(setSizesAt(three, [1], [3, 1]));
    expect(asBranch(resized.children[1] ?? null).sizes).toEqual([0.75, 0.25]);
    // A wrong count is ignored.
    expect(setSizesAt(three, [], [1, 1, 1])).toBe(three);
  });

  test("equalize evens every level", () => {
    const three = asBranch(insertLeaf(pair("a", "b"), "b", "c", "down"));
    const skewed = setSizesAt(setSizesAt(three, [], [4, 1]), [1], [1, 4]);
    expect(isEqualized(skewed)).toBe(false);
    expect(isEqualized(equalizeNode(skewed))).toBe(true);
  });

  test("a tree read from disk is checked and tidied", () => {
    const written = JSON.parse(
      JSON.stringify(insertLeaf(pair("0", "1"), "1", "2", "down"))
    );
    expect(leafOrder(asBranch(parseSplitNode(written)))).toEqual([
      "0",
      "1",
      "2",
    ]);
    expect(parseSplitNode({ type: "leaf", tabId: "" })).toBeNull();
    expect(parseSplitNode("nope")).toBeNull();
    expect(parseSplitNode({ type: "branch", children: [] })).toBeNull();
    // Missing sizes fall back to equal shares.
    const noSizes = asBranch(
      parseSplitNode({
        type: "branch",
        orientation: "rows",
        children: [
          { type: "leaf", tabId: "0" },
          { type: "leaf", tabId: "1" },
        ],
      })
    );
    expect(noSizes.sizes).toEqual([0.5, 0.5]);
  });
});

describe("split layout", () => {
  const box = { width: 1000, height: 600 };

  test("panes tile the container without gaps or overlap", () => {
    const root = asBranch(
      setSizesAt(insertLeaf(pair("a", "b"), "b", "c", "down"), [], [0.6, 0.4])
    );
    const layout = computeSplitLayout(root);
    const a = paneRectPixels(layout.panes.get("a") ?? never(), box);
    const b = paneRectPixels(layout.panes.get("b") ?? never(), box);
    const c = paneRectPixels(layout.panes.get("c") ?? never(), box);
    expect(a).toEqual({ left: 0, top: 0, width: 600, height: 600 });
    expect(b).toEqual({ left: 600, top: 0, width: 400, height: 300 });
    expect(c).toEqual({ left: 600, top: 300, width: 400, height: 300 });
    expect(layout.dividers).toHaveLength(2);
    const area = [a, b, c].reduce(
      (total, rect) => total + rect.width * rect.height,
      0
    );
    expect(area).toBe(box.width * box.height);
  });

  test("a divider sits on the border of its two panes", () => {
    const layout = computeSplitLayout(pair("a", "b"));
    const divider = layout.dividers[0] ?? never();
    const line = paneRectPixels(divider.rect, box);
    expect(line.left).toBe(500);
    expect(line.width).toBe(0);
    expect(line.height).toBe(600);
    expect(divider.path).toEqual([]);
    expect(divider.boundary).toBe(0);
  });

  test("a drag moves only the two neighbours and stops at the minimum", () => {
    expect(resizeAtDivider([0.5, 0.5], 0, 100, 1000)).toEqual([0.6, 0.4]);
    const clamped = resizeAtDivider([0.5, 0.5], 0, -5000, 1000);
    expect(clamped[0]).toBeCloseTo(MIN_PANE_FRACTION);
    expect(clamped[1]).toBeCloseTo(1 - MIN_PANE_FRACTION);
    const three = resizeAtDivider([0.2, 0.3, 0.5], 1, 100, 1000);
    expect(three[0]).toBe(0.2);
    expect(three[1]).toBeCloseTo(0.4);
    expect(three[2]).toBeCloseTo(0.4);
  });

  test("the pointer picks the nearest edge, or the middle when allowed", () => {
    const pane = { left: 0, top: 0, width: 400, height: 300 };
    expect(zoneAtPoint(20, 150, pane, true)).toBe("left");
    expect(zoneAtPoint(380, 150, pane, true)).toBe("right");
    expect(zoneAtPoint(200, 10, pane, true)).toBe("up");
    expect(zoneAtPoint(200, 290, pane, true)).toBe("down");
    expect(zoneAtPoint(200, 150, pane, true)).toBe("center");
    expect(zoneAtPoint(200, 150, pane, false)).not.toBe("center");
    expect(zonePreview(pane, "right")).toEqual({
      left: 200,
      top: 0,
      width: 200,
      height: 300,
    });
    expect(zonePreview(pane, "center")).toEqual(pane);
  });
});

function never(): never {
  throw new Error("missing layout entry");
}
