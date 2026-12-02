import { describe, expect, test } from "bun:test";
import {
  placeResultOverSource,
  updateNewLayer,
} from "@/components/editor/new-layer-placement";
import type {
  EditorStore,
  ImageLayer,
  Layer,
} from "@/stores/use-editor-store";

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
