import { describe, expect, test } from "bun:test";
import { applyLayerNames } from "@/components/editor/layers-panel/use-auto-rename";
import { rectLayer, storeWithLayers } from "@/test-support/editor-layers";

const open = () => storeWithLayers([rectLayer("a"), rectLayer("b")]);
const names = (store: ReturnType<typeof open>) =>
  store.getState().layers.map((layer) => layer.name);

describe("names from the AI", () => {
  test("every new name is taken back with one undo", () => {
    const store = open();
    const before = names(store);
    applyLayerNames(
      store,
      new Map([
        ["a", "Cat"],
        ["b", "Dog"],
        ["gone", "Bird"],
      ])
    );
    expect(names(store)).toEqual(["Cat", "Dog"]);
    store.getState().undo();
    expect(names(store)).toEqual(before);
  });

  test("a name that stays the same adds no undo step", () => {
    const store = open();
    const { historyIndex, layers } = store.getState();
    applyLayerNames(store, new Map([["a", layers[0]?.name ?? ""]]));
    expect(store.getState().historyIndex).toBe(historyIndex);
  });
});
