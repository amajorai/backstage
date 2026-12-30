import { describe, expect, test } from "bun:test";
import { planGroup, planRemoveFromGroup } from "@/lib/layer-group-move";
import type { Layer } from "@/stores/use-editor-store";
import {
  groupLayer,
  pageBackground,
  rectLayer,
  storeWithLayers,
} from "@/test-support/editor-layers";

const stack = (layers: readonly Layer[] | null | undefined) =>
  (layers ?? []).map((l) => `${l.id}${l.groupId ? `@${l.groupId}` : ""}`);

describe("Remove from Group (B47)", () => {
  test("the layer lands right above the group it left, not on top of the page", () => {
    const store = storeWithLayers([
      pageBackground(1280, 720),
      groupLayer("card"),
      rectLayer("card-bg", { groupId: "card" }),
      rectLayer("badge", { groupId: "card" }),
      rectLayer("title", { groupId: "card" }),
      rectLayer("sticker"),
      rectLayer("logo"),
    ]);
    store.getState().moveLayerToGroup("badge", null);
    expect(stack(store.getState().layers)).toEqual([
      "bg",
      "card",
      "card-bg@card",
      "title@card",
      "badge",
      "sticker",
      "logo",
    ]);
    expect(store.getState().historyPast.at(-1)?.label).toBe(
      "Remove from Group"
    );
  });

  test("a layer in a nested group goes one level up, into the outer group", () => {
    const result = planRemoveFromGroup(
      [
        groupLayer("outer"),
        groupLayer("inner", { groupId: "outer" }),
        rectLayer("a", { groupId: "inner" }),
        rectLayer("b", { groupId: "inner" }),
        rectLayer("c", { groupId: "outer" }),
      ],
      "a"
    );
    expect(stack(result)).toEqual([
      "outer",
      "inner@outer",
      "b@inner",
      "a@outer",
      "c@outer",
    ]);
  });

  test("a nested group header leaves with its children", () => {
    const result = planRemoveFromGroup(
      [
        groupLayer("outer"),
        groupLayer("inner", { groupId: "outer" }),
        rectLayer("a", { groupId: "inner" }),
        rectLayer("c", { groupId: "outer" }),
        rectLayer("top"),
      ],
      "inner"
    );
    expect(stack(result)).toEqual([
      "outer",
      "c@outer",
      "inner",
      "a@inner",
      "top",
    ]);
  });

  test("a layer in no group is no step at all", () => {
    const store = storeWithLayers([rectLayer("a"), rectLayer("b")]);
    store.getState().moveLayerToGroup("a", null);
    expect(stack(store.getState().layers)).toEqual(["a", "b"]);
    expect(store.getState().historyPast).toHaveLength(0);
  });

  test("moving into a group still puts the layer after the group's last child", () => {
    const store = storeWithLayers([
      groupLayer("g"),
      rectLayer("a", { groupId: "g" }),
      rectLayer("loose"),
    ]);
    store.getState().moveLayerToGroup("loose", "g");
    expect(stack(store.getState().layers)).toEqual(["g", "a@g", "loose@g"]);
  });
});

describe("Group Layers keeps other groups whole", () => {
  const nested = [
    groupLayer("g"),
    rectLayer("a", { groupId: "g" }),
    rectLayer("b", { groupId: "g" }),
    rectLayer("top"),
  ];

  test("loose layers are grouped where the topmost one was", () => {
    const layers = [
      rectLayer("a"),
      rectLayer("b"),
      rectLayer("c"),
      rectLayer("d"),
    ];
    expect(stack(planGroup(layers, ["a", "c"], groupLayer("new")))).toEqual([
      "b",
      "new",
      "a@new",
      "c@new",
      "d",
    ]);
  });

  test("regression: a new group from one child stays inside its group", () => {
    expect(stack(planGroup(nested, ["a"], groupLayer("new")))).toEqual([
      "g",
      "new@g",
      "a@new",
      "b@g",
      "top",
    ]);
  });

  test("regression: a grouped group takes its children along", () => {
    expect(stack(planGroup(nested, ["g", "top"], groupLayer("new")))).toEqual([
      "new",
      "g@new",
      "a@g",
      "b@g",
      "top@new",
    ]);
  });

  test("a layer that leaves its group does not split that group", () => {
    const layers = [rectLayer("low"), ...nested];
    expect(stack(planGroup(layers, ["low", "a"], groupLayer("new")))).toEqual([
      "g",
      "b@g",
      "new",
      "low@new",
      "a@new",
      "top",
    ]);
  });

  test("the store action is one undo step, and none without layers", () => {
    const store = storeWithLayers(nested);
    store.getState().createGroup([]);
    expect(store.getState().historyPast).toHaveLength(0);
    store.getState().createGroup(["g", "top"]);
    const { activeLayerIds, historyPast, layers } = store.getState();
    expect(historyPast.map((e) => e.label)).toEqual(["Group Layers"]);
    expect(activeLayerIds).toEqual([layers[0].id]);
    expect(layers.map((l) => l.id).slice(1)).toEqual(["g", "a", "b", "top"]);
    store.getState().undo();
    expect(stack(store.getState().layers)).toEqual(stack(nested));
  });

  test("a layer moved into a group lands after the group inside it", () => {
    const store = storeWithLayers([
      groupLayer("outer"),
      groupLayer("inner", { groupId: "outer" }),
      rectLayer("a", { groupId: "inner" }),
      rectLayer("loose"),
    ]);
    store.getState().moveLayerToGroup("loose", "outer");
    expect(stack(store.getState().layers)).toEqual([
      "outer",
      "inner@outer",
      "a@inner",
      "loose@outer",
    ]);
  });
});
