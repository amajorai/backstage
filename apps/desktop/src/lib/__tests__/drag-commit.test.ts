import { describe, expect, test } from "bun:test";
import { dragEndPositions } from "@/lib/drag-commit";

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
