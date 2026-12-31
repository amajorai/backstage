import { beforeEach, describe, expect, test } from "bun:test";
import {
  createEditorStore,
  type EditorStore,
  type GroupLayer,
  type Layer,
  type Page,
  type ShapeLayer,
} from "@/stores/use-editor-store";

const rect = (id: string, extra: Partial<ShapeLayer> = {}): ShapeLayer => ({
  id,
  type: "shape",
  shapeType: "rect",
  name: id,
  visible: true,
  locked: false,
  x: 10,
  y: 10,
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
  ...extra,
});

const group = (id: string): GroupLayer => ({
  id,
  type: "group",
  name: id,
  visible: true,
  locked: false,
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
  collapsed: false,
});

// A fresh store per load, as each image tab gets its own
let editorStore: EditorStore = createEditorStore();

const load = (pages: Page[], activeLayerIds: string[] = []) => {
  editorStore = createEditorStore();
  editorStore.setState({
    pages,
    activePageIndex: 0,
    layers: pages[0].layers,
    activeLayerIds,
    historyPast: [],
    historyFuture: [],
    historyIndex: -1,
    userGuides: { h: [], v: [] },
    canvasWidth: 1280,
    canvasHeight: 720,
  });
};

const state = () => editorStore.getState();
const ids = () => state().layers.map((l) => l.id);
const xOf = (id: string) => state().layers.find((l) => l.id === id)?.x;

/** One labelled edit, the way the editor does it: push, then change. */
const edit = (label: string, id: string, x: number) => {
  state().pushHistory(label);
  state().updateLayer(id, { x });
};

beforeEach(() => {
  beforeEachReset();
});

describe("no-op actions add no undo step (B2)", () => {
  test("bring forward on the top layer", () => {
    const before = state().pages;
    state().moveLayer("b", "up");
    expect(state().historyPast).toHaveLength(0);
    expect(state().pages).toBe(before);
  });

  test("deleting only locked layers", () => {
    state().removeLayers(["bg"]);
    expect(state().historyPast).toHaveLength(0);
    expect(ids()).toEqual(["bg", "a", "b"]);
  });

  test("deleting a layer of a locked group", () => {
    load([
      {
        id: "p",
        layers: [{ ...group("g"), locked: true }, rect("in", { groupId: "g" })],
      } as Page,
    ]);
    state().removeLayers(["in"]);
    expect(ids()).toEqual(["g", "in"]);
    expect(state().canUndo()).toBe(false);
  });

  test("removing the only page", () => {
    state().removePage(0);
    expect(state().historyPast).toHaveLength(0);
    expect(state().pages).toHaveLength(1);
  });

  test("a real delete skips locked layers and is one step", () => {
    state().removeLayers(["bg", "a", "b"]);
    expect(ids()).toEqual(["bg"]);
    expect(state().historyPast.map((e) => e.label)).toEqual(["Delete Layers"]);
    state().undo();
    expect(ids()).toEqual(["bg", "a", "b"]);
  });
});

describe("selection after undo and redo (B4)", () => {
  test("undo of a duplicate drops the copy from the selection", () => {
    state().duplicateLayer("a");
    const copyId = state().activeLayerIds[0];
    expect(copyId).not.toBe("a");
    expect(ids()).toContain(copyId);
    state().undo();
    expect(ids()).not.toContain(copyId);
    expect(state().activeLayerIds).toEqual([]);
  });

  test("layers that still exist stay selected", () => {
    state().setActiveLayers(["a"]);
    edit("Move", "a", 99);
    state().undo();
    expect(state().activeLayerIds).toEqual(["a"]);
  });
});

describe("duplicate layer placement (B6)", () => {
  test("the copy sits right above its source, offset 20/20", () => {
    state().duplicateLayer("a");
    const copyId = state().activeLayerIds[0];
    expect(ids()).toEqual(["bg", "a", copyId, "b"]);
    const copy = state().layers[2];
    expect(copy.x).toBe(30);
    expect(copy.y).toBe(30);
  });

  test("a duplicated group child stays inside its group", () => {
    load([
      {
        id: "page-1",
        layers: [
          group("g"),
          rect("c1", { groupId: "g" }),
          rect("c2", { groupId: "g" }),
          rect("top"),
        ],
      },
    ]);
    state().duplicateLayer("c1");
    const copyId = state().activeLayerIds[0];
    const layers = state().layers;
    const copyIndex = layers.findIndex((l) => l.id === copyId);
    expect(layers[copyIndex].groupId).toBe("g");
    // inside the contiguous span after the header and before "top"
    expect(copyIndex).toBeGreaterThan(0);
    expect(copyIndex).toBeLessThan(layers.findIndex((l) => l.id === "top"));
  });
});

describe("duplicate page (B8)", () => {
  test("children on the copy point to the copied group, not the source one", () => {
    load([
      {
        id: "page-1",
        layers: [
          group("g"),
          rect("c1", { groupId: "g" }),
          rect("c2", { groupId: "g" }),
        ],
      },
    ]);
    state().duplicatePage(0);
    expect(state().pages).toHaveLength(2);
    expect(state().activePageIndex).toBe(1);
    const copy = state().pages[1].layers;
    const header = copy.find((l) => l.type === "group") as Layer;
    expect(header.id).not.toBe("g");
    const children = copy.filter((l) => l.type !== "group");
    expect(children.map((l) => l.groupId)).toEqual([header.id, header.id]);
    for (const l of copy) {
      expect(["g", "c1", "c2"]).not.toContain(l.id);
    }
    // the source page is untouched
    expect(state().pages[0].layers.map((l) => l.groupId)).toEqual([
      undefined,
      "g",
      "g",
    ]);
  });
});

describe("history entries", () => {
  test("undo and redo walk back and forth through exact states (B3)", () => {
    edit("One", "a", 1);
    edit("Two", "a", 2);
    edit("Three", "a", 3);
    state().undo();
    state().undo();
    state().undo();
    expect(xOf("a")).toBe(10);
    state().redo();
    expect(xOf("a")).toBe(1);
    state().redo();
    state().redo();
    expect(xOf("a")).toBe(3);
    // a new edit after undo clears the redo branch
    state().undo();
    edit("Other", "b", 77);
    expect(state().historyFuture).toHaveLength(0);
    expect(xOf("a")).toBe(2);
  });

  test("an older entry does not change when the current layer changes", () => {
    edit("Move", "a", 50);
    const entry = state().historyPast[0];
    state().updateLayer("a", { x: 60 });
    expect(entry.pages[0].layers.find((l) => l.id === "a")?.x).toBe(10);
  });

  test("history keeps at most 50 entries and drops the oldest", () => {
    for (let i = 1; i <= 55; i++) {
      edit(`Edit ${i}`, "a", i);
    }
    expect(state().historyPast).toHaveLength(50);
    expect(state().historyPast[0].label).toBe("Edit 6");
    expect(state().historyPast[49].label).toBe("Edit 55");
  });
});

describe("the history index tells saved from unsaved", () => {
  const index = () => state().historyIndex;

  test("regression: an edit after save and undo does not count as saved", () => {
    edit("One", "a", 1);
    edit("Two", "a", 2);
    const saved = index();
    state().undo();
    expect(index()).not.toBe(saved);
    edit("Other", "a", 77);
    expect(index()).not.toBe(saved);
    state().undo();
    edit("Another", "a", 78);
    expect(index()).not.toBe(saved);
  });

  test("undo, redo and a jump back to the saved state count as saved", () => {
    edit("One", "a", 1);
    state().undo();
    edit("Two", "a", 2);
    const saved = index();
    edit("Three", "a", 3);
    state().undo();
    expect(index()).toBe(saved);
    state().undo();
    expect(index()).not.toBe(saved);
    state().redo();
    expect(index()).toBe(saved);
    state().jumpToHistory(0);
    expect(index()).not.toBe(saved);
    state().jumpToHistory(1);
    expect(index()).toBe(saved);
  });

  test("steps kept by an older version, without a number, still count", () => {
    edit("One", "a", 1);
    edit("Two", "a", 2);
    const saved = index();
    state().undo();
    editorStore.setState({
      historyPast: state().historyPast.map(({ historyIndex: _, ...e }) => e),
      historyFuture: state().historyFuture.map(
        ({ historyIndex: _, ...e }) => e
      ),
    });
    state().redo();
    expect(index()).toBe(saved);
    state().undo();
    edit("Other", "a", 77);
    expect(index()).not.toBe(saved);
  });
});

describe("jumpToHistory matches undo and redo", () => {
  const snapshot = () => ({
    x: xOf("a"),
    past: state().historyPast.map((e) => e.label),
    future: state().historyFuture.map((e) => e.label),
  });

  const threeEdits = () => {
    edit("One", "a", 1);
    edit("Two", "a", 2);
    edit("Three", "a", 3);
  };

  test("jumping two rows back equals two undos, labels included", () => {
    threeEdits();
    state().undo();
    state().undo();
    const viaUndo = snapshot();

    beforeEachReset();
    threeEdits();
    state().jumpToHistory(1);
    const viaJump = snapshot();

    expect(viaUndo).toEqual({
      x: 1,
      past: ["One"],
      future: ["Two", "Three"],
    });
    expect(viaJump).toEqual(viaUndo);
  });

  test("jumping forward equals redo, and the panel never shows _current", () => {
    threeEdits();
    state().jumpToHistory(0);
    expect(snapshot()).toEqual({
      x: 10,
      past: [],
      future: ["One", "Two", "Three"],
    });
    state().jumpToHistory(2);
    expect(snapshot()).toEqual({
      x: 2,
      past: ["One", "Two"],
      future: ["Three"],
    });
    state().redo();
    expect(snapshot()).toEqual({
      x: 3,
      past: ["One", "Two", "Three"],
      future: [],
    });
  });

  test("jumping to the current row or out of range changes nothing", () => {
    threeEdits();
    const before = snapshot();
    state().jumpToHistory(3);
    state().jumpToHistory(-1);
    state().jumpToHistory(9);
    expect(snapshot()).toEqual(before);
  });
});

function beforeEachReset() {
  load([
    {
      id: "page-1",
      layers: [rect("bg", { locked: true }), rect("a"), rect("b")],
    },
  ]);
}
