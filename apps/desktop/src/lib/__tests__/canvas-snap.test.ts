import { describe, expect, test } from "bun:test";
import {
  type RotatedBox,
  type SnapScene,
  snapMovedBox,
  snapPosition,
  snapResizedBox,
  snapTargets,
} from "@/lib/canvas-snap";
import type { ShapeLayer } from "@/stores/use-editor-store";

const shape = (id: string, changes: Partial<ShapeLayer>): ShapeLayer => ({
  cornerRadius: 0,
  fill: "#000",
  height: 100,
  id,
  locked: false,
  name: id,
  opacity: 1,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  shapeType: "rect",
  stroke: "",
  strokeWidth: 0,
  type: "shape",
  visible: true,
  width: 100,
  x: 0,
  y: 0,
  ...changes,
});

const scene = (changes: Partial<SnapScene> = {}): SnapScene => ({
  activeLayerIds: [],
  layers: [],
  size: { height: 600, width: 1000 },
  userGuides: { h: [], v: [] },
  ...changes,
});

const box = (
  x: number,
  y: number,
  width: number,
  height: number,
  rotation = 0
): RotatedBox => ({ height, rotation, width, x, y });

describe("snap targets", () => {
  test("the canvas has its edges and middles", () => {
    const targets = snapTargets(scene());
    expect(targets.v.map((t) => t.pos)).toEqual([0, 1000, 500]);
    expect(targets.h.map((t) => t.pos)).toEqual([0, 600, 300]);
  });

  test("guides count, selected and hidden layers do not", () => {
    const targets = snapTargets(
      scene({
        activeLayerIds: ["selected"],
        layers: [
          shape("selected", { x: 10 }),
          shape("hidden", { visible: false, x: 20 }),
          shape("other", { scaleX: 2, x: 30 }),
        ],
        userGuides: { h: [], v: [77] },
      })
    );
    expect(targets.v.map((t) => t.pos)).toEqual([
      0, 1000, 500, 77, 30, 230, 130,
    ]);
  });
});

describe("snapping a moved box", () => {
  test("goes to the closest line and shows a guide along both", () => {
    const targets = snapTargets(
      scene({ layers: [shape("other", { x: 300, y: 400 })] })
    );
    const snap = snapMovedBox(box(306, 50, 80, 80), targets, 20);
    expect(snap.dx).toBe(4);
    expect(snap.guides.vertical).toEqual([{ end: 500, pos: 350, start: 50 }]);
  });

  test("stays where it is when nothing is near", () => {
    const snap = snapMovedBox(box(120, 130, 40, 40), snapTargets(scene()), 20);
    expect(snap).toEqual({
      dx: 0,
      dy: 0,
      guides: { horizontal: [], vertical: [] },
    });
  });

  test("a new guide snaps too", () => {
    const { v } = snapTargets(scene());
    expect(snapPosition(508, v, 20)).toBe(500);
    expect(snapPosition(540, v, 20)).toBe(540);
  });
});

describe("snapping a resized box", () => {
  const options = {
    isFromCenter: false,
    minWidth: 10,
    points: { h: [], v: [300] },
    threshold: 20,
  };

  test("only the edge that moved snaps", () => {
    expect(
      snapResizedBox(box(100, 0, 100, 50), box(100, 0, 190, 50), options)
    ).toEqual(box(100, 0, 200, 50));
    expect(
      snapResizedBox(box(400, 0, 100, 50), box(310, 0, 190, 50), options)
    ).toEqual(box(300, 0, 200, 50));
  });

  test("a corner keeps the side ratio", () => {
    expect(
      snapResizedBox(box(100, 0, 100, 50), box(100, 0, 190, 95), options)
    ).toEqual(box(100, 0, 200, 100));
  });

  test("from the middle both edges move as much", () => {
    expect(
      snapResizedBox(box(150, 0, 100, 50), box(110, 0, 180, 50), {
        ...options,
        isFromCenter: true,
      })
    ).toEqual(box(100, 0, 200, 50));
  });

  test("a turned box is left alone", () => {
    const turned = box(100, 0, 190, 50, Math.PI / 6);
    expect(
      snapResizedBox(box(100, 0, 100, 50, Math.PI / 6), turned, options)
    ).toBe(turned);
  });

  test("too small: the box stays as it was", () => {
    const before = box(100, 0, 100, 50);
    expect(snapResizedBox(before, box(100, 0, 5, 50), options)).toBe(before);
  });
});
