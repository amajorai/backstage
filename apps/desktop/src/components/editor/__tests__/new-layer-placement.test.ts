import { describe, expect, test } from "bun:test";
import {
  addResultOverSource,
  placeResultOverSource,
  updateNewLayer,
} from "@/components/editor/new-layer-placement";
import type { EditorStore, ImageLayer, Layer } from "@/stores/use-editor-store";
import { imageLayer, storeWithLayers } from "@/test-support/editor-layers";

/** The part of the editor store the placement reads and writes. */
const fakeStore = (layers: Layer[], activeLayerIds: string[]) => {
  const updates: { id: string; change: Partial<Layer> }[] = [];
  const store = {
    getState: () => ({
      layers,
      activeLayerIds,
      updateLayer: (id: string, change: Partial<Layer>) => {
        updates.push({ id, change });
      },
    }),
  } as unknown as EditorStore;
  return { store, updates };
};

const image = (id: string, change: Partial<ImageLayer> = {}): ImageLayer =>
  ({
    id,
    type: "image",
    name: id,
    dataUrl: "data:image/png;base64,AAAA",
    x: 100,
    y: 50,
    width: 400,
    height: 300,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    visible: true,
    locked: false,
    cornerRadius: 0,
    ...change,
  }) as ImageLayer;

describe("updateNewLayer", () => {
  test("changes the active layer", () => {
    const { store, updates } = fakeStore([], ["new"]);
    updateNewLayer(store, { x: 5, y: 6 });
    expect(updates).toEqual([{ id: "new", change: { x: 5, y: 6 } }]);
  });

  test("does nothing when no layer is active", () => {
    const { store, updates } = fakeStore([], []);
    updateNewLayer(store, { x: 5 });
    expect(updates).toEqual([]);
  });
});

describe("placeResultOverSource", () => {
  test("a result of the same aspect takes the source's box", () => {
    const source = image("src");
    const { store, updates } = fakeStore([source], ["new"]);
    placeResultOverSource(store, source, 1600, 1200);
    expect(updates).toEqual([
      {
        id: "new",
        change: {
          x: 100,
          y: 50,
          width: 400,
          height: 300,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
        },
      },
    ]);
  });

  test("a wider result keeps the width and is centred vertically", () => {
    const source = image("src");
    const { store, updates } = fakeStore([source], ["new"]);
    placeResultOverSource(store, source, 800, 400);
    expect(updates[0]?.change).toMatchObject({
      x: 100,
      y: 100,
      width: 400,
      height: 200,
    });
  });

  test("the vertical centring follows the source's scale and rotation", () => {
    const source = image("src", { rotation: 90, scaleY: 2 });
    const { store, updates } = fakeStore([source], ["new"]);
    placeResultOverSource(store, source, 800, 400);
    const change = updates[0]?.change as ImageLayer;
    // Half the lost height (50) times scaleY (2), turned by 90 degrees: the
    // box moves 100 to the left along the canvas x axis.
    expect(change.x).toBeCloseTo(0);
    expect(change.y).toBeCloseTo(50);
    expect(change.rotation).toBe(90);
    expect(change.scaleY).toBe(2);
  });

  test("uses where the source is now, not where it was when the job began", () => {
    const before = image("src");
    const moved = image("src", { x: 900, y: 700 });
    const { store, updates } = fakeStore([moved], ["new"]);
    placeResultOverSource(store, before, 400, 300);
    expect(updates[0]?.change).toMatchObject({ x: 900, y: 700 });
  });

  test("keeps the source's flips", () => {
    const source = image("src", { flipHorizontal: true, flipVertical: true });
    const { store, updates } = fakeStore([source], ["new"]);
    placeResultOverSource(store, source, 400, 300);
    expect(updates[0]?.change).toMatchObject({
      flipHorizontal: true,
      flipVertical: true,
    });
  });

  test("a result without a size keeps the source's height", () => {
    const source = image("src");
    const { store, updates } = fakeStore([source], ["new"]);
    placeResultOverSource(store, source, 0, 0);
    expect(updates[0]?.change).toMatchObject({ width: 400, height: 300 });
  });

  test("does nothing when the active layer is the source or none", () => {
    const source = image("src");
    const onSource = fakeStore([source], ["src"]);
    placeResultOverSource(onSource.store, source, 400, 300);
    const none = fakeStore([source], []);
    placeResultOverSource(none.store, source, 400, 300);
    expect(onSource.updates).toEqual([]);
    expect(none.updates).toEqual([]);
  });
});

describe("addResultOverSource", () => {
  const RESULT = {
    dataUrl: "data:image/png;base64,BBBB",
    height: 1200,
    width: 1600,
  };
  const twoPages = (activePageIndex: number) => {
    const source = imageLayer("src", { x: 100, y: 50 });
    const store = storeWithLayers([source]);
    const pages = [
      ...store.getState().pages,
      { id: "page-2", layers: [imageLayer("other")] },
    ];
    store.setState({
      activeLayerIds: [],
      activePageIndex,
      layers: pages[activePageIndex].layers,
      pages,
    });
    return { source, store };
  };

  test("a result for the page on screen is added there and selected", () => {
    const { source, store } = twoPages(0);
    addResultOverSource(store, source, RESULT);
    const { activeLayerIds, historyPast, layers } = store.getState();
    expect(layers).toHaveLength(2);
    expect(layers[1]).toMatchObject({ x: 100, y: 50, width: 400, height: 300 });
    expect(activeLayerIds).toEqual([layers[1].id]);
    expect(historyPast).toHaveLength(1);
  });

  test("regression: after a page change it still goes to its source's page", () => {
    const { source, store } = twoPages(1);
    addResultOverSource(store, source, RESULT);
    const { activePageIndex, historyPast, layers, pages } = store.getState();
    expect(activePageIndex).toBe(1);
    expect(layers.map((l) => l.id)).toEqual(["other"]);
    expect(pages[1].layers).toBe(layers);
    expect(pages[0].layers).toHaveLength(2);
    expect(pages[0].layers[1]).toMatchObject({
      dataUrl: RESULT.dataUrl,
      x: 100,
      y: 50,
      width: 400,
      height: 300,
    });
    expect(historyPast.map((e) => e.label)).toEqual(["Add Image"]);
    store.getState().undo();
    expect(store.getState().pages[0].layers.map((l) => l.id)).toEqual(["src"]);
  });
});
