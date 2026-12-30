import { describe, expect, test } from "bun:test";
import {
  commitMove,
  dragEndPositions,
  movableIds,
  movedPositions,
} from "@/lib/drag-commit";
import { createEditorStore, type ShapeLayer } from "@/stores/use-editor-store";

describe("dragEndPositions (B39)", () => {
  test("an unselected shape dragged while other layers are selected is saved", () => {
    const updates = dragEndPositions({ id: "shape", x: 140, y: 75 }, [
      { id: "photo", x: 0, y: 0 },
    ]);
    expect(updates).toEqual({ shape: { x: 140, y: 75 } });
  });

  test("an unselected shape dragged with nothing selected is saved", () => {
    expect(dragEndPositions({ id: "shape", x: -5, y: 12.5 }, [])).toEqual({
      shape: { x: -5, y: 12.5 },
    });
  });

  test("dragging one node of a multi-selection saves every selected node", () => {
    const updates = dragEndPositions({ id: "a", x: 30, y: 40 }, [
      { id: "a", x: 30, y: 40 },
      { id: "b", x: 230, y: 40 },
    ]);
    expect(updates).toEqual({ a: { x: 30, y: 40 }, b: { x: 230, y: 40 } });
  });

  test("the dragged node's own position wins over a stale selection entry", () => {
    const updates = dragEndPositions({ id: "a", x: 99, y: 1 }, [
      { id: "a", x: 0, y: 0 },
    ]);
    expect(updates.a).toEqual({ x: 99, y: 1 });
  });
});

describe("movableIds", () => {
  test("regression: a locked layer in the selection does not move along", () => {
    const layers = [
      { id: "background", locked: true },
      { id: "photo", locked: false },
      { id: "title", locked: false },
    ];
    expect(movableIds(layers, ["background", "title"])).toEqual(["title"]);
    expect(movableIds(layers, ["background"])).toEqual([]);
  });
});

describe("commitMove: only a real move is an undo step", () => {
  const rect = (id: string, x: number, y: number): ShapeLayer => ({
    id,
    type: "shape",
    shapeType: "rect",
    name: id,
    visible: true,
    locked: false,
    x,
    y,
    width: 100,
    height: 50,
    fill: "#ff0000",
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

  test("a click on the selected layer without moving leaves the project clean", () => {
    const store = openedProject();
    // press and release on the background: the nodes end where they started
    const added = commitMove(store.getState(), { background: { x: 0, y: 0 } });
    expect(added).toBe(false);
    expect(store.getState().historyPast).toHaveLength(0);
    expect(store.getState().historyIndex).toBe(savedIndex);
  });

  test("a multi-selection released in place adds nothing either", () => {
    const store = openedProject();
    const updates = dragEndPositions({ id: "logo", x: 40, y: 30 }, [
      { id: "background", x: 0, y: 0 },
      { id: "logo", x: 40, y: 30 },
    ]);
    expect(commitMove(store.getState(), updates)).toBe(false);
    expect(store.getState().historyIndex).toBe(savedIndex);
  });

  test("a real move is one Move step that undo takes back to the saved state", () => {
    const store = openedProject();
    const added = commitMove(store.getState(), {
      background: { x: 0, y: 0 },
      logo: { x: 140, y: 80 },
    });
    expect(added).toBe(true);
    const state = store.getState();
    expect(state.historyPast.map((e) => e.label)).toEqual(["Move"]);
    expect(state.historyIndex).not.toBe(savedIndex);
    expect(state.layers.find((l) => l.id === "logo")).toMatchObject({
      x: 140,
      y: 80,
    });
    // the undo entry holds the position from before the move
    state.undo();
    expect(store.getState().historyIndex).toBe(savedIndex);
    expect(store.getState().layers.find((l) => l.id === "logo")).toMatchObject({
      x: 40,
      y: 30,
    });
  });

  test("movedPositions skips unknown layers and unchanged ones", () => {
    expect(
      movedPositions([{ id: "a", x: 1, y: 2 }], {
        a: { x: 1, y: 2 },
        gone: { x: 5, y: 5 },
      })
    ).toEqual({});
    expect(
      movedPositions([{ id: "a", x: 1, y: 2 }], { a: { x: 1, y: 3 } })
    ).toEqual({ a: { x: 1, y: 3 } });
  });
});
