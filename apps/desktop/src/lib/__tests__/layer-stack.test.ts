import { describe, expect, test } from "bun:test";
import {
  cloneLayersWithNewIds,
  collectCopyLayers,
  duplicateUnits,
  expandSelectionToNodeIds,
  getSpanEnd,
  moveUnitStep,
  moveUnitToEdge,
  reorderStack,
  resolveClickTarget,
  selectionHasGroup,
  selectionScope,
} from "@/lib/layer-stack";
import type { GroupLayer, Layer, ShapeLayer } from "@/stores/use-editor-store";

const base = {
  visible: true,
  locked: false,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
};

const rect = (
  id: string,
  groupId?: string,
  extra: Partial<ShapeLayer> = {}
): ShapeLayer => ({
  ...base,
  id,
  name: id,
  type: "shape",
  shapeType: "rect",
  x: 10,
  y: 10,
  width: 50,
  height: 50,
  fill: "#000",
  stroke: "",
  strokeWidth: 0,
  cornerRadius: 0,
  ...(groupId ? { groupId } : {}),
  ...extra,
});

const group = (
  id: string,
  groupId?: string,
  extra: Partial<GroupLayer> = {}
): GroupLayer => ({
  ...base,
  id,
  name: id,
  type: "group",
  x: 0,
  y: 0,
  collapsed: false,
  ...(groupId ? { groupId } : {}),
  ...extra,
});

const ids = (layers: Layer[] | null): string[] =>
  (layers ?? []).map((l) => l.id);

const parentOf = (layers: Layer[] | null, id: string): string | undefined =>
  layers?.find((l) => l.id === id)?.groupId;

// bg, a, G[g1, g2], b, H[h1, I[i1]]
const stack = (): Layer[] => [
  rect("bg"),
  rect("a"),
  group("G"),
  rect("g1", "G"),
  rect("g2", "G"),
  rect("b"),
  group("H"),
  rect("h1", "H"),
  group("I", "H"),
  rect("i1", "I"),
];

const counter = () => {
  let n = 0;
  return () => {
    n++;
    return `n${n}`;
  };
};

describe("spans", () => {
  test("span of a group covers nested descendants", () => {
    const layers = stack();
    expect(getSpanEnd(layers, 2)).toBe(5);
    expect(getSpanEnd(layers, 6)).toBe(10);
    expect(getSpanEnd(layers, 8)).toBe(10);
    expect(getSpanEnd(layers, 1)).toBe(2);
  });
});

describe("moveUnitStep (B9)", () => {
  test("group header moves forward as a whole, past the next sibling", () => {
    expect(ids(moveUnitStep(stack(), "G", "up"))).toEqual([
      "bg",
      "a",
      "b",
      "G",
      "g1",
      "g2",
      "H",
      "h1",
      "I",
      "i1",
    ]);
  });

  test("a top-level layer jumps over a whole group, never into it", () => {
    const result = moveUnitStep(stack(), "a", "up");
    expect(ids(result)).toEqual([
      "bg",
      "G",
      "g1",
      "g2",
      "a",
      "b",
      "H",
      "h1",
      "I",
      "i1",
    ]);
    expect(parentOf(result, "a")).toBeUndefined();
  });

  test("moving b down jumps over group G", () => {
    expect(ids(moveUnitStep(stack(), "b", "down")).slice(0, 6)).toEqual([
      "bg",
      "a",
      "b",
      "G",
      "g1",
      "g2",
    ]);
  });

  test("a child stays inside its group; at the group's edge it is a no-op", () => {
    expect(ids(moveUnitStep(stack(), "g1", "up")).slice(2, 5)).toEqual([
      "G",
      "g2",
      "g1",
    ]);
    expect(moveUnitStep(stack(), "g2", "up")).toBeNull();
    expect(moveUnitStep(stack(), "g1", "down")).toBeNull();
  });

  test("top of the page and bottom of the page are no-ops", () => {
    expect(moveUnitStep(stack(), "H", "up")).toBeNull();
    expect(moveUnitStep(stack(), "bg", "down")).toBeNull();
  });

  test("nested group moves among its siblings", () => {
    expect(ids(moveUnitStep(stack(), "I", "down")).slice(6)).toEqual([
      "H",
      "I",
      "i1",
      "h1",
    ]);
  });
});

describe("moveUnitToEdge", () => {
  test("bring a group child to front stays in its group", () => {
    const result = moveUnitToEdge(stack(), "h1", "front");
    expect(ids(result).slice(6)).toEqual(["H", "I", "i1", "h1"]);
    expect(parentOf(result, "h1")).toBe("H");
  });

  test("send a group to back keeps its span", () => {
    expect(ids(moveUnitToEdge(stack(), "G", "back")).slice(0, 4)).toEqual([
      "G",
      "g1",
      "g2",
      "bg",
    ]);
  });

  test("already at the edge is a no-op", () => {
    expect(moveUnitToEdge(stack(), "H", "front")).toBeNull();
  });
});

describe("reorderStack", () => {
  test("a layer dropped between two children joins that group", () => {
    // a (index 1) to between g1 and g2: splice semantics, to = 3
    const result = reorderStack(stack(), 1, 3);
    expect(ids(result).slice(0, 5)).toEqual(["bg", "G", "g1", "a", "g2"]);
    expect(parentOf(result, "a")).toBe("G");
  });

  test("a child dropped outside its group leaves it", () => {
    const result = reorderStack(stack(), 3, 0);
    expect(ids(result).slice(0, 2)).toEqual(["g1", "bg"]);
    expect(parentOf(result, "g1")).toBeUndefined();
  });

  test("a child dropped at the top end of its own group stays in it", () => {
    // g1 (3) to the slot right after g2 (to = 4)
    const result = reorderStack(stack(), 3, 4);
    expect(ids(result).slice(2, 5)).toEqual(["G", "g2", "g1"]);
    expect(parentOf(result, "g1")).toBe("G");
  });

  test("a group moves with its nested span", () => {
    const result = reorderStack(stack(), 6, 0);
    expect(ids(result).slice(0, 5)).toEqual(["H", "h1", "I", "i1", "bg"]);
    expect(parentOf(result, "i1")).toBe("I");
    expect(parentOf(result, "I")).toBe("H");
  });

  test("same place is a no-op", () => {
    expect(reorderStack(stack(), 1, 1)).toBeNull();
  });
});

describe("copy and paste (B7)", () => {
  test("copying a group takes its whole span", () => {
    expect(ids(collectCopyLayers(stack(), ["H"]))).toEqual([
      "H",
      "h1",
      "I",
      "i1",
    ]);
  });

  test("locked selected layers are not copied, a child is not copied twice", () => {
    const layers = stack().map((l) =>
      l.id === "bg" ? { ...l, locked: true } : l
    );
    expect(ids(collectCopyLayers(layers, ["bg", "G", "g1"]))).toEqual([
      "G",
      "g1",
      "g2",
    ]);
  });

  test("pasted group children point to the pasted header", () => {
    const copied = collectCopyLayers(stack(), ["G"]);
    const { layers, rootIds } = cloneLayersWithNewIds(copied, 20, counter());
    expect(ids(layers)).toEqual(["n1", "n2", "n3"]);
    expect(layers[1].groupId).toBe("n1");
    expect(layers[2].groupId).toBe("n1");
    expect(rootIds).toEqual(["n1"]);
    expect(layers[1].x).toBe(30);
    expect(layers[0].x).toBe(0);
  });

  test("a pasted child alone does not claim the original group", () => {
    const copied = collectCopyLayers(stack(), ["g1"]);
    const { layers, rootIds } = cloneLayersWithNewIds(copied, 20, counter());
    expect(layers[0].groupId).toBeUndefined();
    expect(rootIds).toEqual(["n1"]);
  });
});

describe("duplicateUnits (B5, B6)", () => {
  test("duplicating a group copies its nested span right above it", () => {
    const result = duplicateUnits(stack(), ["H"], 20, counter());
    expect(ids(result?.layers ?? null).slice(10)).toEqual([
      "n1",
      "n2",
      "n3",
      "n4",
    ]);
    const layers = result?.layers ?? [];
    expect(layers[11].groupId).toBe("n1");
    expect(layers[12].groupId).toBe("n1");
    expect(layers[13].groupId).toBe("n3");
    expect(result?.newIds).toEqual(["n1"]);
  });

  test("several layers in one call, each copy above its source, child stays in group", () => {
    const result = duplicateUnits(stack(), ["a", "g1"], 20, counter());
    expect(ids(result?.layers ?? null).slice(0, 7)).toEqual([
      "bg",
      "a",
      "n1",
      "G",
      "g1",
      "n2",
      "g2",
    ]);
    expect(parentOf(result?.layers ?? null, "n2")).toBe("G");
    expect(result?.newIds).toEqual(["n1", "n2"]);
  });

  test("a member that lies apart from its group is copied too, into the group", () => {
    // As older versions saved it: h2 above another group, i1 under its header
    const apart = [
      rect("bg"),
      rect("i1", "I"),
      group("H"),
      group("I", "H"),
      group("G"),
      rect("g1", "G"),
      rect("h2", "H"),
    ];
    const layers = duplicateUnits(apart, ["H"], 20, counter())?.layers ?? [];
    expect(layers.map((l) => l.id)).toEqual([
      "bg",
      "i1",
      "H",
      "I",
      "n1",
      "n2",
      "n3",
      "n4",
      "G",
      "g1",
      "h2",
    ]);
    expect(layers.slice(4, 8).map((l) => [l.name, l.groupId])).toEqual([
      ["H", undefined],
      ["I", "n1"],
      ["i1", "n2"],
      ["h2", "n1"],
    ]);
  });

  test("nothing selected gives null", () => {
    expect(duplicateUnits(stack(), [], 20, counter())).toBeNull();
  });
});

describe("canvas group selection", () => {
  test("a click on a nested child selects the outermost group", () => {
    expect(resolveClickTarget(stack(), "i1", undefined)).toBe("H");
    expect(resolveClickTarget(stack(), "a", undefined)).toBe("a");
  });

  test("inside a group, a click selects the direct member", () => {
    expect(resolveClickTarget(stack(), "i1", "H")).toBe("I");
    expect(resolveClickTarget(stack(), "h1", "H")).toBe("h1");
    expect(resolveClickTarget(stack(), "i1", "I")).toBe("i1");
  });

  test("a click outside the entered group selects at page level", () => {
    expect(resolveClickTarget(stack(), "g1", "H")).toBe("G");
  });

  test("scope is the common parent of the selection", () => {
    expect(selectionScope(stack(), ["h1", "I"])).toBe("H");
    expect(selectionScope(stack(), ["G"])).toBeUndefined();
    expect(selectionScope(stack(), ["g1", "h1"])).toBeUndefined();
    expect(selectionScope(stack(), [])).toBeUndefined();
  });

  test("a selected group acts through its visible, unlocked descendants", () => {
    expect(expandSelectionToNodeIds(stack(), ["H"])).toEqual(["h1", "i1"]);
    expect(expandSelectionToNodeIds(stack(), ["H", "h1", "a"])).toEqual([
      "a",
      "h1",
      "i1",
    ]);
    const hidden = stack().map((l) =>
      l.id === "I" ? { ...l, visible: false } : l
    );
    expect(expandSelectionToNodeIds(hidden, ["H"])).toEqual(["h1"]);
    const locked = stack().map((l) =>
      l.id === "G" ? { ...l, locked: true } : l
    );
    expect(expandSelectionToNodeIds(locked, ["G"])).toEqual([]);
  });

  test("selectionHasGroup", () => {
    expect(selectionHasGroup(stack(), ["a", "G"])).toBe(true);
    expect(selectionHasGroup(stack(), ["a", "g1"])).toBe(false);
  });
});
