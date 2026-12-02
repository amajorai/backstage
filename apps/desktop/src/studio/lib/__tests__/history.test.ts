import { describe, expect, test } from "bun:test";
import { deepEqual, UndoHistory } from "@/studio/lib/history";

interface Doc {
  padding: number;
  clips: { id: string; speed: number }[];
}

const doc = (padding: number, speed = 1): Doc => ({
  padding,
  clips: [{ id: "a", speed }],
});

describe("commit, undo and redo", () => {
  test("each commit is one undo step", () => {
    const history = new UndoHistory(doc(0));
    history.commit(doc(1), "Padding");
    history.commit(doc(2), "Padding");
    expect(history.present.padding).toBe(2);
    expect(history.undo()?.padding).toBe(1);
    expect(history.undo()?.padding).toBe(0);
    expect(history.undo()).toBeNull();
    expect(history.canUndo).toBe(false);
  });

  test("redo walks forward again and a new commit clears it", () => {
    const history = new UndoHistory(doc(0));
    history.commit(doc(1), "One");
    history.commit(doc(2), "Two");
    history.undo();
    expect(history.redoLabel).toBe("Two");
    expect(history.redo()?.padding).toBe(2);
    expect(history.redo()).toBeNull();
    history.undo();
    history.commit(doc(5), "Five");
    expect(history.canRedo).toBe(false);
    expect(history.undoLabel).toBe("Five");
  });

  test("a commit that changes nothing adds no entry", () => {
    const history = new UndoHistory(doc(0));
    expect(history.commit(doc(0), "Same")).toBe(false);
    expect(history.canUndo).toBe(false);
  });

  test("labels follow the entry across undo and redo", () => {
    const history = new UndoHistory(doc(0));
    history.commit(doc(1), "Split clip");
    expect(history.undoLabel).toBe("Split clip");
    history.undo();
    expect(history.undoLabel).toBeNull();
    expect(history.redoLabel).toBe("Split clip");
  });

  test("the oldest entries are dropped past the limit", () => {
    const history = new UndoHistory(doc(0), { limit: 3 });
    for (let i = 1; i <= 10; i++) {
      history.commit(doc(i), `Step ${i}`);
    }
    let steps = 0;
    while (history.undo()) {
      steps += 1;
    }
    expect(steps).toBe(3);
    expect(history.present.padding).toBe(7);
  });
});

describe("transactions", () => {
  test("a drag with many updates makes exactly one entry", () => {
    const history = new UndoHistory(doc(0));
    history.begin();
    for (let i = 1; i <= 50; i++) {
      history.commit(doc(i / 100), "Padding");
    }
    expect(history.canUndo).toBe(false);
    expect(history.end("Padding")).toBe(true);
    expect(history.present.padding).toBe(0.5);
    expect(history.undo()?.padding).toBe(0);
    expect(history.canUndo).toBe(false);
    expect(history.redo()?.padding).toBe(0.5);
  });

  test("a drag that ends where it began makes no entry", () => {
    const history = new UndoHistory(doc(0));
    history.begin();
    history.commit(doc(3), "Padding");
    history.commit(doc(0), "Padding");
    expect(history.end("Padding")).toBe(false);
    expect(history.canUndo).toBe(false);
  });

  test("a drag without updates makes no entry and keeps redo", () => {
    const history = new UndoHistory(doc(0));
    history.commit(doc(1), "One");
    history.undo();
    history.begin();
    history.end("Nothing");
    expect(history.canRedo).toBe(true);
  });

  test("nested transactions make one entry at the outermost end", () => {
    const history = new UndoHistory(doc(0));
    history.begin();
    history.commit(doc(1), "Inner");
    history.begin();
    history.commit(doc(2), "Inner");
    expect(history.end("Inner")).toBe(false);
    expect(history.end("Outer")).toBe(true);
    expect(history.undoLabel).toBe("Outer");
    expect(history.undo()?.padding).toBe(0);
  });

  test("undo is refused while a transaction is open", () => {
    const history = new UndoHistory(doc(0));
    history.commit(doc(1), "One");
    history.begin();
    history.commit(doc(2), "Drag");
    expect(history.undo()).toBeNull();
    history.end("Drag");
    expect(history.undo()?.padding).toBe(1);
  });

  test("cancel goes back to where the transaction began", () => {
    const history = new UndoHistory(doc(0));
    history.begin();
    history.commit(doc(4), "Drag");
    expect(history.cancel().padding).toBe(0);
    expect(history.inTransaction).toBe(false);
    expect(history.canUndo).toBe(false);
  });

  test("an end without a begin does nothing", () => {
    const history = new UndoHistory(doc(0));
    expect(history.end("Stray")).toBe(false);
    expect(history.canUndo).toBe(false);
  });

  test("reset forgets everything", () => {
    const history = new UndoHistory(doc(0));
    history.commit(doc(1), "One");
    history.reset(doc(9));
    expect(history.present.padding).toBe(9);
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
  });
});

describe("deepEqual", () => {
  test("compares nested plain data", () => {
    expect(deepEqual(doc(1, 2), doc(1, 2))).toBe(true);
    expect(deepEqual(doc(1, 2), doc(1, 3))).toBe(false);
    expect(deepEqual([1, 2], [1, 2, 3])).toBe(false);
    expect(deepEqual({ a: 1 }, [1])).toBe(false);
    expect(deepEqual(null, {})).toBe(false);
  });

  test("an undefined key counts as absent", () => {
    expect(deepEqual({ a: 1, b: undefined }, { a: 1 })).toBe(true);
  });
});
