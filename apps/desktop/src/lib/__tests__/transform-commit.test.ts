import { describe, expect, test } from "bun:test";
import { commitTransform, transformChanged } from "@/lib/transform-commit";
import { createEditorStore, type ShapeLayer } from "@/stores/use-editor-store";

const rect = (id: string, x: number, y: number): ShapeLayer => ({
  id,
  type: "shape",
  shapeType: "rect",
  name: id,
  visible: true,
  locked: false,
  x,
  y,
  width: 1280,
  height: 720,
  fill: "#ffffff",
  stroke: "",
  strokeWidth: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
  cornerRadius: 0,
});

/** A project as it is right after opening: saved at history index -1. */
const openedProject = () => {
  const store = createEditorStore();
  const layers = [rect("background", 0, 0), rect("logo", 40, 30)];
  store.setState({
    pages: [{ id: "page-1", layers }],
    activePageIndex: 0,
    layers,
    activeLayerIds: ["background"],
    historyPast: [],
    historyFuture: [],
    historyIndex: -1,
  });
  return store;
};
const savedIndex = -1;

describe("commitTransform: only a real resize or rotate is an undo step", () => {
  test("a press and release on a handle of a freshly opened project leaves it clean", () => {
    const store = openedProject();
    const before = store.getState().pages;
    // transformend writes the node's unchanged values back to the store
    store.getState().updateLayer("background", {
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
    });
    expect(commitTransform(store.getState(), before, ["background"])).toBe(
      false
    );
    expect(store.getState().historyIndex).toBe(savedIndex);
    expect(store.getState().historyPast).toEqual([]);
  });

  test("a real resize adds one Transform step, and undo goes back to the saved state", () => {
    const store = openedProject();
    const before = store.getState().pages;
    store.getState().updateLayer("logo", { x: 20, scaleX: 1.5, scaleY: 1.5 });
    expect(commitTransform(store.getState(), before, ["logo"])).toBe(true);
    expect(store.getState().historyIndex).toBe(savedIndex + 1);
    expect(store.getState().historyPast.map((h) => h.label)).toEqual([
      "Transform",
    ]);

    store.getState().undo();
    expect(store.getState().historyIndex).toBe(savedIndex);
    const logo = store.getState().layers.find((l) => l.id === "logo");
    expect(logo).toMatchObject({ x: 40, scaleX: 1, scaleY: 1 });
  });

  test("a rotation counts as a change", () => {
    const store = openedProject();
    const before = store.getState().pages;
    store.getState().updateLayer("logo", { rotation: 15 });
    expect(commitTransform(store.getState(), before, ["logo"])).toBe(true);
  });

  test("a change to a layer that was not transformed is not this step's", () => {
    const store = openedProject();
    const before = store.getState().pages;
    store.getState().updateLayer("logo", { x: 99 });
    expect(commitTransform(store.getState(), before, ["background"])).toBe(
      false
    );
  });
});

describe("transformChanged", () => {
  const text = (fontSize: number, width: number) => ({
    id: "title",
    x: 10,
    y: 10,
    fontSize,
    width,
  });

  test("a missing rotation or scale is the same as none", () => {
    const was = [{ layers: [{ id: "a", x: 1, y: 2 }] }];
    const now = [
      { layers: [{ id: "a", x: 1, y: 2, rotation: 0, scaleX: 1, scaleY: 1 }] },
    ];
    expect(transformChanged(was, now, ["a"])).toBe(false);
  });

  test("float noise is no change", () => {
    const was = [{ layers: [{ id: "a", x: 0.1 + 0.2, y: 0 }] }];
    const now = [{ layers: [{ id: "a", x: 0.3, y: 0 }] }];
    expect(transformChanged(was, now, ["a"])).toBe(false);
  });

  test("a text corner drag changes the font size and width", () => {
    expect(
      transformChanged(
        [{ layers: [text(48, 300)] }],
        [{ layers: [text(72, 450)] }],
        ["title"]
      )
    ).toBe(true);
  });

  test("a layer that is gone counts as a change", () => {
    expect(
      transformChanged([{ layers: [{ id: "a" }] }], [{ layers: [] }], ["a"])
    ).toBe(true);
  });
});
