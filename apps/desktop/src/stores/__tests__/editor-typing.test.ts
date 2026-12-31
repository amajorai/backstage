import { describe, expect, test } from "bun:test";
import type { EditorStore } from "@/stores/use-editor-store";
import { storeWithLayers, textLayer } from "@/test-support/editor-layers";

// Text typed on the canvas: unsaved from the first letter, one undo step for
// all of it, and no step at all when nothing changed.

const open = () =>
  storeWithLayers([
    textLayer("title", { text: "Old title" }),
    textLayer("other", { text: "Other" }),
  ]);
const textOf = (store: EditorStore, id = "title") => {
  const layer = store.getState().layers.find((l) => l.id === id);
  return layer?.type === "text" ? layer.text : undefined;
};
const steps = (store: EditorStore) =>
  store.getState().historyPast.map(({ label }) => label);
/** Each text as the box reports it while the user types. */
const type = (store: EditorStore, ...texts: string[]) => {
  for (const text of texts) {
    store.getState().typeText("title", text);
  }
};

describe("typing in a text layer", () => {
  test("counts as unsaved from the first letter", () => {
    const store = open();
    const saved = store.getState().historyIndex;
    type(store, "N");
    expect(textOf(store)).toBe("N");
    expect(store.getState().pages[0].layers).toBe(store.getState().layers);
    expect(store.getState().historyIndex).not.toBe(saved);
  });

  test("is one step, and undo brings the whole old text", () => {
    const store = open();
    const saved = store.getState().historyIndex;
    type(store, "N", "Ne", "New");
    store.getState().endTyping();
    expect(steps(store)).toEqual(["Edit Text"]);
    store.getState().undo();
    expect(textOf(store)).toBe("Old title");
    expect(store.getState().historyIndex).toBe(saved);
    store.getState().redo();
    expect(textOf(store)).toBe("New");
  });

  test("undo while the box is open also brings the whole old text", () => {
    const store = open();
    type(store, "N", "Ne");
    store.getState().undo();
    expect(textOf(store)).toBe("Old title");
    // Typing goes on: a step of its own
    type(store, "Old title!");
    store.getState().endTyping();
    expect(steps(store)).toEqual(["Edit Text"]);
    store.getState().undo();
    expect(textOf(store)).toBe("Old title");
  });

  test("opening and closing without a change leaves everything as it was", () => {
    const store = open();
    store.getState().pushHistory("Move");
    store.getState().undo();
    const before = store.getState();
    type(store, "Old title");
    before.endTyping();
    expect(store.getState()).toBe(before);
  });

  test("typing back to the old text is no change, and redo stays", () => {
    const store = open();
    store.getState().pushHistory("Move");
    store.getState().undo();
    const { historyFuture, historyIndex } = store.getState();
    type(store, "Old title!", "Old title");
    store.getState().endTyping();
    expect(steps(store)).toEqual([]);
    expect(store.getState().historyIndex).toBe(historyIndex);
    expect(store.getState().historyFuture).toEqual(historyFuture);
  });

  test("the next time the box opens is another step", () => {
    const store = open();
    type(store, "One");
    store.getState().endTyping();
    type(store, "Two");
    store.getState().endTyping();
    expect(steps(store)).toEqual(["Edit Text", "Edit Text"]);
    store.getState().undo();
    expect(textOf(store)).toBe("One");
  });

  test("text in another layer is another step", () => {
    const store = open();
    type(store, "New");
    store.getState().typeText("other", "Changed");
    store.getState().endTyping();
    store.getState().undo();
    expect(textOf(store)).toBe("New");
    expect(textOf(store, "other")).toBe("Other");
  });

  test("another edit in between keeps its own step", () => {
    const store = open();
    type(store, "New");
    store.getState().pushHistory("Move");
    store.getState().updateLayer("other", { x: 50 });
    type(store, "Newer");
    store.getState().endTyping();
    expect(steps(store)).toEqual(["Edit Text", "Move", "Edit Text"]);
    store.getState().undo();
    expect(textOf(store)).toBe("New");
  });

  test("a layer that is gone or holds no text changes nothing", () => {
    const store = open();
    const before = store.getState();
    before.typeText("nothing", "New");
    expect(store.getState()).toBe(before);
  });
});

describe("a save while the box is open", () => {
  test("the letters after it are unsaved again", () => {
    const store = open();
    type(store, "N", "Ne");
    const saved = store.getState().historyIndex;
    type(store, "New");
    expect(store.getState().historyIndex).not.toBe(saved);
  });

  test("going back to the old text is unsaved, and so is every later edit", () => {
    const store = open();
    const numbers = new Set<number>();
    for (const text of ["O", "Ol", "Old"]) {
      type(store, text);
      numbers.add(store.getState().historyIndex);
    }
    // Any of them may be on disk now, with half a title
    type(store, "Old title");
    store.getState().endTyping();
    for (let i = 0; i < 5; i++) {
      expect(numbers.has(store.getState().historyIndex)).toBe(false);
      store.getState().pushHistory("Move");
      store.getState().updateLayer("other", { x: i });
    }
  });
});
