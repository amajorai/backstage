import { describe, expect, test } from "bun:test";
import {
  alignDelta,
  countArrangeUnits,
  distributeDeltas,
  getSelectionBounds,
  planAlign,
  planDistribute,
  planTranslate,
} from "@/lib/layer-arrange";
import type { Rect } from "@/lib/layer-geometry";
import type { Layer } from "@/stores/use-editor-store";
import { group, rect, rounded } from "./layer-fixtures";

describe("align and distribute maths", () => {
  const target: Rect = { x: 0, y: 0, width: 100, height: 100 };
  const box: Rect = { x: 30, y: 40, width: 20, height: 10 };

  test("alignDelta for every edge", () => {
    expect(alignDelta(box, target, "left")).toEqual({ x: -30, y: 0 });
    expect(alignDelta(box, target, "center")).toEqual({ x: 10, y: 0 });
    expect(alignDelta(box, target, "right")).toEqual({ x: 50, y: 0 });
    expect(alignDelta(box, target, "top")).toEqual({ x: 0, y: -40 });
    expect(alignDelta(box, target, "middle")).toEqual({ x: 0, y: 5 });
    expect(alignDelta(box, target, "bottom")).toEqual({ x: 0, y: 50 });
  });

  test("equal spacing keeps the outer boxes and evens the gaps", () => {
    const boxes: Rect[] = [
      { x: 0, y: 0, width: 10, height: 10 },
      { x: 100, y: 0, width: 30, height: 10 },
      { x: 20, y: 0, width: 20, height: 10 },
    ];
    const d = distributeDeltas(boxes, "horizontal", "spacing");
    // span 0..130, sizes 60, gap 35: [0..10] [45..65] [100..130]
    expect(d[0].x).toBeCloseTo(0, 6);
    expect(d[2].x).toBeCloseTo(25, 6);
    expect(d[1].x).toBeCloseTo(0, 6);
    expect(d.every((p) => p.y === 0)).toBe(true);
  });

  test("distribute centres steps the centres evenly, vertically", () => {
    const boxes: Rect[] = [
      { x: 0, y: 0, width: 10, height: 10 },
      { x: 0, y: 10, width: 10, height: 40 },
      { x: 0, y: 95, width: 10, height: 10 },
    ];
    const d = distributeDeltas(boxes, "vertical", "centers");
    // centres 5, 30, 100 -> 5, 52.5, 100
    expect(d[1].y).toBeCloseTo(22.5, 6);
    expect(d[0].y).toBeCloseTo(0, 6);
    expect(d[2].y).toBeCloseTo(0, 6);
  });

  test("fewer than three boxes are not distributed", () => {
    const d = distributeDeltas(
      [box, { ...box, x: 90 }],
      "horizontal",
      "spacing"
    );
    expect(d).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ]);
  });
});

describe("selection plans", () => {
  const canvas = { width: 1000, height: 500 };

  test("a single layer aligns to the canvas, by its true box", () => {
    const e = rect("e", 300, 100, 200, 100, { shapeType: "ellipse" });
    // Left edge of the ellipse (x - w/2) goes to 0, so x becomes w/2
    const left = planAlign([e], ["e"], ["left"], canvas);
    expect(left.get("e")).toEqual({ x: 100, y: 100 });
    const centre = planAlign([e], ["e"], ["center", "middle"], canvas);
    expect(centre.get("e")).toEqual({ x: 500, y: 250 });
    const r = rect("r", 0, 0, 100, 50);
    expect(planAlign([r], ["r"], ["right", "bottom"], canvas).get("r")).toEqual(
      {
        x: 900,
        y: 450,
      }
    );
  });

  test("several layers align to the selection box; nothing moves needlessly", () => {
    const layers = [rect("a", 10, 0, 50, 50), rect("b", 200, 80, 20, 20)];
    const moves = planAlign(layers, ["a", "b"], ["left"], canvas);
    expect(moves.has("a")).toBe(false);
    expect(moves.get("b")).toEqual({ x: 10, y: 80 });
  });

  test("a locked layer is a reference but never moves", () => {
    const bg = rect("bg", 0, 0, 1000, 500, { locked: true });
    const a = rect("a", 300, 300, 50, 50);
    const moves = planAlign([bg, a], ["bg", "a"], ["right"], canvas);
    expect(moves.has("bg")).toBe(false);
    expect(moves.get("a")).toEqual({ x: 950, y: 300 });
  });

  test("a selected group moves as one with its children, never twice", () => {
    const layers: Layer[] = [
      group("g"),
      rect("a", 100, 100, 10, 10, { groupId: "g" }),
      rect("b", 150, 120, 10, 10, { groupId: "g" }),
      rect("c", 400, 0, 10, 10),
    ];
    expect(countArrangeUnits(layers, ["g", "a", "c"])).toBe(2);
    const moves = planAlign(layers, ["g", "a", "c"], ["top"], canvas);
    expect(moves.get("a")).toEqual({ x: 100, y: 0 });
    expect(moves.get("b")).toEqual({ x: 150, y: 20 });
    expect(moves.has("c")).toBe(false);
    expect(moves.has("g")).toBe(false);
    expect(rounded(getSelectionBounds(layers, ["g", "c"]))).toEqual(
      rounded({
        x: 100,
        y: 0,
        width: 310,
        height: 130,
      })
    );
  });

  test("distribute plan spaces units evenly", () => {
    const layers = [
      rect("a", 0, 0, 10, 10),
      rect("b", 15, 0, 10, 10),
      rect("c", 90, 0, 10, 10),
    ];
    const moves = planDistribute(
      layers,
      ["a", "b", "c"],
      "horizontal",
      "spacing"
    );
    expect(moves.get("b")).toEqual({ x: 45, y: 0 });
    expect(moves.size).toBe(1);
  });

  test("translate skips locked layers and moves group children", () => {
    const layers: Layer[] = [
      rect("bg", 0, 0, 10, 10, { locked: true }),
      group("g"),
      rect("a", 5, 5, 10, 10, { groupId: "g" }),
      rect("l", 5, 5, 10, 10, { groupId: "g", locked: true }),
    ];
    const moves = planTranslate(layers, ["bg", "g"], 10, -1);
    expect(moves.get("a")).toEqual({ x: 15, y: 4 });
    expect(moves.has("bg")).toBe(false);
    expect(moves.has("l")).toBe(false);
    expect(planTranslate(layers, ["a"], 0, 0).size).toBe(0);
  });

  test("a layer picked inside a locked group stays where it is", () => {
    const layers: Layer[] = [
      group("g", { locked: true }),
      rect("a", 5, 5, 10, 10, { groupId: "g" }),
      rect("b", 5, 5, 10, 10),
    ];
    expect([...planTranslate(layers, ["a", "b"], 10, 0).keys()]).toEqual(["b"]);
    expect(planAlign(layers, ["a"], ["left"], canvas).size).toBe(0);
  });
});
