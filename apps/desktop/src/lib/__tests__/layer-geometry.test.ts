import { describe, expect, test } from "bun:test";
import {
  alignDelta,
  countArrangeUnits,
  distributeDeltas,
  estimateTextHeight,
  frameToLayerUpdate,
  getLayerBounds,
  getLayerFrame,
  getSelectionBounds,
  getStackLayerBounds,
  planAlign,
  planDistribute,
  planTranslate,
  type Rect,
  regularPolygonPoints,
  resizeFrame,
  starShapePoints,
  type TextMeasure,
} from "@/lib/layer-geometry";
import type {
  GroupLayer,
  ImageLayer,
  Layer,
  ShapeLayer,
  TextLayer,
} from "@/stores/use-editor-store";

const base = {
  visible: true,
  locked: false,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
};

const rect = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Partial<ShapeLayer> = {}
): ShapeLayer => ({
  ...base,
  id,
  name: id,
  type: "shape",
  shapeType: "rect",
  x,
  y,
  width,
  height,
  fill: "#000",
  stroke: "",
  strokeWidth: 0,
  cornerRadius: 0,
  ...extra,
});

const image = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Partial<ImageLayer> = {}
): ImageLayer => ({
  ...base,
  id,
  name: id,
  type: "image",
  dataUrl: "",
  x,
  y,
  width,
  height,
  cornerRadius: 0,
  ...extra,
});

const text = (id: string, extra: Partial<TextLayer> = {}): TextLayer => ({
  ...base,
  id,
  name: id,
  type: "text",
  text: "Hello",
  x: 10,
  y: 20,
  width: 300,
  fontSize: 40,
  fontFamily: "Inter",
  fontStyle: "normal",
  fill: "#fff",
  stroke: "",
  strokeWidth: 0,
  shadowColor: "",
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  ...extra,
});

const group = (id: string, extra: Partial<GroupLayer> = {}): GroupLayer => ({
  ...base,
  id,
  name: id,
  type: "group",
  x: 0,
  y: 0,
  collapsed: false,
  ...extra,
});

/** Rect rounded to 6 decimals, so float noise does not fail toEqual. */
const rounded = (r: Rect | null): Rect | null => {
  if (!r) {
    return null;
  }
  const round = (v: number): number => Math.round(v * 1e6) / 1e6 + 0;
  return {
    x: round(r.x),
    y: round(r.y),
    width: round(r.width),
    height: round(r.height),
  };
};

const measure50: TextMeasure = (l) => ({ width: l.width ?? 300, height: 50 });

describe("visual bounds per layer type", () => {
  test("rect and image span x..x+w*scale from the top-left", () => {
    expect(
      rounded(getLayerBounds(rect("a", 10, 20, 100, 50, { scaleX: 2 })))
    ).toEqual(
      rounded({
        x: 10,
        y: 20,
        width: 200,
        height: 50,
      })
    );
    expect(
      rounded(getLayerBounds(image("i", 5, 5, 40, 30, { scaleY: 0.5 })))
    ).toEqual(
      rounded({
        x: 5,
        y: 5,
        width: 40,
        height: 15,
      })
    );
  });

  test("rotation turns around x/y (the node origin)", () => {
    expect(
      rounded(getLayerBounds(rect("a", 100, 100, 200, 100, { rotation: 90 })))
    ).toEqual(
      rounded({
        x: 0,
        y: 100,
        width: 100,
        height: 200,
      })
    );
  });

  test("negative scale (flipped by the transformer) mirrors around x/y", () => {
    expect(
      rounded(getLayerBounds(rect("a", 100, 0, 50, 10, { scaleX: -1 })))
    ).toEqual(
      rounded({
        x: 50,
        y: 0,
        width: 50,
        height: 10,
      })
    );
  });

  test("ellipse is centred on x/y, also rotated (B30)", () => {
    const e = rect("e", 100, 100, 200, 100, { shapeType: "ellipse" });
    expect(rounded(getLayerBounds(e))).toEqual(
      rounded({ x: 0, y: 50, width: 200, height: 100 })
    );
    expect(rounded(getLayerBounds({ ...e, rotation: 90 }))).toEqual(
      rounded({
        x: 50,
        y: 0,
        width: 100,
        height: 200,
      })
    );
    // 45 degrees: exact ellipse box, smaller than the rotated rectangle's
    const b = getLayerBounds({ ...e, rotation: 45 }) as Rect;
    const half = Math.sqrt((100 ** 2 + 50 ** 2) / 2);
    expect(b.width).toBeCloseTo(half * 2, 6);
    expect(b.height).toBeCloseTo(half * 2, 6);
  });

  test("polygon and star use their real vertices, centred on x/y", () => {
    const tri = rect("t", 0, 0, 200, 200, { shapeType: "polygon", sides: 3 });
    const h = 100 * Math.sin(Math.PI / 3);
    expect(rounded(getLayerBounds(tri))).toEqual(
      rounded({
        x: -h,
        y: -100,
        width: h * 2,
        height: 150,
      })
    );
    // radius is min(w, h) / 2, scale applies after
    const wide = rect("w", 0, 0, 400, 200, {
      shapeType: "polygon",
      sides: 4,
      scaleX: 2,
    });
    expect(rounded(getLayerBounds(wide))).toEqual(
      rounded({
        x: -200,
        y: -100,
        width: 400,
        height: 200,
      })
    );
    const star = rect("s", 0, 0, 200, 200, {
      shapeType: "star",
      starPoints: 5,
    });
    const b = getLayerBounds(star) as Rect;
    expect(b.y).toBeCloseTo(-100, 6);
    expect(b.y + b.height).toBeCloseTo(100 * Math.cos(Math.PI / 5), 6);
  });

  test("shape vertex helpers match Konva's formulas", () => {
    const square = regularPolygonPoints(10, 4);
    expect(square[0].x).toBeCloseTo(0, 6);
    expect(square[0].y).toBeCloseTo(-10, 6);
    expect(square[1].x).toBeCloseTo(10, 6);
    expect(starShapePoints(10, 5, 5)).toHaveLength(10);
    expect(regularPolygonPoints(10, 2)).toHaveLength(0);
  });

  test("text uses the measured height, ignores scale, adds background padding", () => {
    const t = text("t", { scaleX: 3, scaleY: 3 });
    expect(rounded(getLayerBounds(t, measure50))).toEqual(
      rounded({
        x: 10,
        y: 20,
        width: 300,
        height: 50,
      })
    );
    const withBg = text("t", { backgroundColor: "#000", backgroundPadding: 8 });
    expect(rounded(getLayerBounds(withBg, measure50))).toEqual(
      rounded({
        x: 2,
        y: 12,
        width: 316,
        height: 66,
      })
    );
    // An empty background colour draws no box
    const emptyBg = text("t", { backgroundColor: " " });
    expect(rounded(getLayerBounds(emptyBg, measure50))).toEqual(
      rounded({
        x: 10,
        y: 20,
        width: 300,
        height: 50,
      })
    );
  });

  test("text height estimate counts lines and wrapping when nothing is measured", () => {
    const t = text("t", { text: "a\nb", fontSize: 20, lineHeight: 1.5 });
    expect(estimateTextHeight(t)).toBeCloseTo(60, 6);
    // 300 px box, 10 px per char -> 30 chars per line -> 45 chars wrap to 2
    const long = text("t", { text: "x".repeat(45), fontSize: 20 });
    expect(estimateTextHeight(long)).toBeCloseTo(40, 6);
    expect(getLayerBounds(t)?.height).toBeCloseTo(60, 6);
  });

  test("group is the union of its visible descendants, header has no box", () => {
    const layers: Layer[] = [
      group("g"),
      rect("a", 0, 0, 10, 10, { groupId: "g" }),
      group("g2", { groupId: "g" }),
      rect("b", 90, 40, 10, 10, { groupId: "g2" }),
      rect("hidden", 500, 500, 10, 10, { groupId: "g", visible: false }),
    ];
    expect(getLayerBounds(layers[0])).toBeNull();
    expect(rounded(getStackLayerBounds(layers, layers[0]))).toEqual(
      rounded({
        x: 0,
        y: 0,
        width: 100,
        height: 50,
      })
    );
  });
});

describe("frame (Position panel)", () => {
  test("unrotated frame equals the visual box for every anchor convention", () => {
    const e = rect("e", 100, 100, 200, 100, { shapeType: "ellipse" });
    expect(rounded(getLayerFrame(e))).toEqual(
      rounded({ x: 0, y: 50, width: 200, height: 100 })
    );
    expect(getLayerFrame(group("g"))).toBeNull();
  });

  test("rotating through the frame keeps the centre (B41) for a rect", () => {
    const r = rect("a", 100, 100, 200, 100);
    const frame = getLayerFrame(r);
    expect(frame).not.toBeNull();
    const update = frameToLayerUpdate(r, {
      ...(frame as NonNullable<typeof frame>),
      rotation: 90,
    });
    expect(update).not.toBeNull();
    const rotated = { ...r, ...update } as ShapeLayer;
    const b = getLayerBounds(rotated) as Rect;
    expect(b.x + b.width / 2).toBeCloseTo(200, 6);
    expect(b.y + b.height / 2).toBeCloseTo(150, 6);
    expect(b.width).toBeCloseTo(100, 6);
    // The frame x/y do not move when only the rotation changes
    expect(rounded(getLayerFrame(rotated))).toEqual(
      rounded({
        x: 100,
        y: 100,
        width: 200,
        height: 100,
      })
    );
  });

  test("rotating an ellipse leaves x/y alone (it is centred already)", () => {
    const e = rect("e", 100, 100, 200, 100, { shapeType: "ellipse" });
    const frame = getLayerFrame(e);
    const update = frameToLayerUpdate(e, {
      ...(frame as NonNullable<typeof frame>),
      rotation: 33,
    });
    expect(update?.x).toBeCloseTo(100, 6);
    expect(update?.y).toBeCloseTo(100, 6);
  });

  test("setting x, y, w, h round-trips for scaled, flipped and rotated layers", () => {
    const cases: Layer[] = [
      image("i", 10, 20, 400, 300, { scaleX: 0.5, scaleY: 0.5, rotation: 30 }),
      rect("r", 10, 20, 100, 50, { scaleX: -1.5, rotation: -45 }),
      rect("p", 300, 200, 120, 120, {
        shapeType: "polygon",
        sides: 5,
        rotation: 12,
      }),
      rect("s", 300, 200, 120, 80, { shapeType: "star", scaleY: 2 }),
    ];
    for (const layer of cases) {
      const target = { x: 42, y: -7, width: 123, height: 77, rotation: 60 };
      const update = frameToLayerUpdate(layer, target);
      const moved = { ...layer, ...update } as Layer;
      expect(rounded(getLayerFrame(moved))).toEqual(rounded(target));
      expect(getLayerFrame(moved)?.rotation).toBe(60);
    }
  });

  test("a flipped layer stays flipped when resized", () => {
    const r = rect("r", 0, 0, 100, 50, { scaleX: -1 });
    const update = frameToLayerUpdate(r, {
      x: 0,
      y: 0,
      width: 200,
      height: 50,
      rotation: 0,
    });
    expect(update?.scaleX).toBeCloseTo(-2, 6);
  });

  test("text width changes the wrap width, not the scale", () => {
    const t = text("t", { backgroundColor: "#000", backgroundPadding: 5 });
    const frame = getLayerFrame(t, measure50);
    expect(frame?.width).toBeCloseTo(310, 6);
    const update = frameToLayerUpdate(
      t,
      { ...(frame as NonNullable<typeof frame>), width: 210 },
      measure50
    );
    expect(update?.width).toBeCloseTo(200, 6);
    expect(update?.scaleX).toBeUndefined();
    expect(update?.x).toBeCloseTo(10, 6);
    // Never narrower than the minimum box
    const tiny = frameToLayerUpdate(
      t,
      { ...(frame as NonNullable<typeof frame>), width: 1 },
      measure50
    );
    expect(tiny?.width).toBe(40);
  });

  test("resizeFrame keeps the aspect ratio only when asked", () => {
    const f = { x: 0, y: 0, width: 200, height: 100, rotation: 0 };
    expect(resizeFrame(f, "width", 100, true).height).toBeCloseTo(50, 6);
    expect(resizeFrame(f, "width", 100, false).height).toBe(100);
    expect(resizeFrame(f, "height", 50, true).width).toBeCloseTo(100, 6);
    expect(resizeFrame(f, "height", 0, false).height).toBe(1);
  });
});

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
});
