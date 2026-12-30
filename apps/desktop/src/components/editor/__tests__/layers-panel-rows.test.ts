import { describe, expect, test } from "bun:test";
import { buildDisplayItems } from "@/components/editor/layers-panel/display-items";
import {
  dropMove,
  type RowDrop,
} from "@/components/editor/layers-panel/drop-move";
import type { Layer } from "@/stores/use-editor-store";
import {
  groupLayer,
  pageBackground,
  rectLayer,
  storeWithLayers,
} from "@/test-support/editor-layers";

/** The rows from top to bottom, indented by group. */
const rows = (layers: Layer[]) =>
  buildDisplayItems(layers).flatMap(({ children, layer }) => [
    layer.id,
    ...children.map((c) => `${"-".repeat(c.depth)}${c.layer.id}`),
  ]);

describe("the rows of the Layers panel", () => {
  test("shows the top layer first and children under their group", () => {
    const layers = [
      pageBackground(1280, 720),
      groupLayer("g"),
      rectLayer("a", { groupId: "g" }),
      rectLayer("b", { groupId: "g" }),
      rectLayer("top"),
    ];
    expect(rows(layers)).toEqual(["top", "g", "-b", "-a", "bg"]);
    expect(buildDisplayItems(layers)[1].children[0].realIdx).toBe(3);
  });

  test("regression: a group inside a group shows its layers", () => {
    const layers = [
      groupLayer("outer"),
      groupLayer("inner", { groupId: "outer" }),
      rectLayer("a", { groupId: "inner" }),
      rectLayer("b", { groupId: "outer" }),
    ];
    expect(rows(layers)).toEqual(["outer", "-b", "-inner", "--a"]);
    layers[1] = groupLayer("inner", { collapsed: true, groupId: "outer" });
    expect(rows(layers)).toEqual(["outer", "-b", "-inner"]);
  });

  test("regression: a layer apart from its group, or without it, has a row", () => {
    const layers = [
      groupLayer("g"),
      rectLayer("loose"),
      rectLayer("a", { groupId: "g" }),
      rectLayer("orphan", { groupId: "gone" }),
    ];
    expect(rows(layers)).toEqual(["orphan", "loose", "g", "-a"]);
  });
});

/** The stack after a drop, from bottom to top. */
const moved = (
  layers: Layer[],
  dragged: string,
  dropPosition: RowDrop["dropPosition"],
  target: string,
  isOutside = false
) => {
  const at = (id: string) => layers.findIndex((l) => l.id === id);
  const store = storeWithLayers(layers);
  const move = dropMove(layers, {
    dropPosition,
    dropRealIdx: at(target),
    fromRealIdx: at(dragged),
    isOutside,
  });
  if (move) {
    store.getState().reorderLayers(at(dragged), move.toIndex, move.parentId);
  }
  return store
    .getState()
    .layers.map((l) => `${l.id}${l.groupId ? `@${l.groupId}` : ""}`)
    .join(" ");
};

describe("a drop in the Layers panel lands where the line is", () => {
  const flat = [
    pageBackground(1280, 720),
    rectLayer("a"),
    rectLayer("b"),
    rectLayer("c"),
  ];

  test("regression: down to just above the Background stays above it", () => {
    expect(moved(flat, "c", "before", "bg")).toBe("bg c a b");
  });

  test("regression: down to between two rows", () => {
    expect(moved(flat, "c", "before", "a")).toBe("bg a c b");
    expect(moved(flat, "c", "after", "b")).toBe("bg a c b");
  });

  test("up to between two rows", () => {
    expect(moved(flat, "a", "before", "b")).toBe("bg b a c");
    expect(moved(flat, "a", "after", "c")).toBe("bg b a c");
    expect(moved(flat, "a", "before", "c")).toBe("bg b c a");
  });

  test("a line next to the layer's own row changes nothing", () => {
    expect(moved(flat, "b", "before", "a")).toBe("bg a b c");
    expect(moved(flat, "b", "after", "c")).toBe("bg a b c");
    expect(moved(flat, "b", "before", "b")).toBe("bg a b c");
  });

  const grouped = [
    rectLayer("low"),
    groupLayer("g"),
    rectLayer("a", { groupId: "g" }),
    rectLayer("b", { groupId: "g" }),
    rectLayer("top"),
  ];

  test("above or below a group's row", () => {
    expect(moved(grouped, "low", "before", "g")).toBe("g a@g b@g low top");
    expect(moved(grouped, "top", "after", "g")).toBe("low g a@g b@g top@g");
    expect(moved(grouped, "a", "before", "g")).toBe("low g b@g a top");
  });

  test("next to a child joins its group, next to a page layer leaves it", () => {
    expect(moved(grouped, "top", "before", "b")).toBe("low g a@g b@g top@g");
    expect(moved(grouped, "top", "after", "a")).toBe("low g top@g a@g b@g");
    expect(moved(grouped, "b", "before", "low")).toBe("low b g a@g top");
  });

  test("a group moves with its children, and not onto itself", () => {
    expect(moved(grouped, "g", "before", "top")).toBe("low top g a@g b@g");
    expect(moved(grouped, "g", "after", "low")).toBe("g a@g b@g low top");
    expect(moved(grouped, "g", "after", "a")).toBe("low g a@g b@g top");
  });

  test("past the first or the last row is outside every group", () => {
    const groupLast = grouped.slice(1);
    expect(moved(groupLast, "top", "after", "a", true)).toBe("top g a@g b@g");
    expect(moved(groupLast, "b", "after", "a", true)).toBe("b g a@g top");
    expect(moved(groupLast, "a", "before", "top", true)).toBe("g b@g top a");
  });
});
