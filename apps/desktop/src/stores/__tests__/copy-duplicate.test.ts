import { describe, expect, test } from "bun:test";
import {
  groupLayer,
  rectLayer,
  storeWithLayers,
} from "@/test-support/editor-layers";

// B7 and B5 were fixed on claude/merge-all before this branch; these pin the
// store actions the canvas, the Layers panel and the shortcuts call.

describe("copy and paste a group (B7)", () => {
  test("a copied group pastes as a new group holding copies of its children", () => {
    const store = storeWithLayers([
      rectLayer("bg"),
      groupLayer("g"),
      rectLayer("a", { groupId: "g" }),
      rectLayer("b", { groupId: "g" }),
    ]);
    store.getState().setActiveLayers(["g"]);
    store.getState().copyLayers();
    store.getState().pasteLayers();

    const layers = store.getState().layers;
    expect(layers).toHaveLength(7);
    const [header, childA, childB] = layers.slice(4);
    expect(header.type).toBe("group");
    expect(header.id).not.toBe("g");
    expect(childA.groupId).toBe(header.id);
    expect(childB.groupId).toBe(header.id);
    // The originals keep their group
    expect(layers[2].groupId).toBe("g");
    expect(store.getState().activeLayerIds).toEqual([header.id]);
    expect(store.getState().historyPast).toHaveLength(1);
  });

  test("a child copied without its group does not claim the original group", () => {
    const store = storeWithLayers([
      groupLayer("g"),
      rectLayer("a", { groupId: "g" }),
    ]);
    store.getState().setActiveLayers(["a"]);
    store.getState().copyLayers();
    store.getState().pasteLayers();
    const pasted = store.getState().layers.at(-1);
    expect(pasted?.id).not.toBe("a");
    expect(pasted?.groupId).toBeUndefined();
  });
});

describe("duplicate several layers (B5)", () => {
  test("one undo step and every copy selected", () => {
    const store = storeWithLayers([
      rectLayer("a"),
      rectLayer("b"),
      rectLayer("c"),
    ]);
    store.getState().duplicateLayers(["a", "b", "c"]);
    const state = store.getState();
    expect(state.layers).toHaveLength(6);
    expect(state.historyPast.map((h) => h.label)).toEqual(["Duplicate Layers"]);
    expect(state.activeLayerIds).toHaveLength(3);
    for (const id of state.activeLayerIds) {
      expect(["a", "b", "c"]).not.toContain(id);
    }
    store.getState().undo();
    expect(store.getState().layers.map((l) => l.id)).toEqual(["a", "b", "c"]);
  });
});
